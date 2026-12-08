import assert from "node:assert/strict";
import {
  parseReleaseNotes,
  prepareRelease,
  verifyRelease,
} from "../scripts/release-metadata.mjs";

const repo = { owner: "example", repo: "plugin" };
const tag = "v4.1.1";
const name = `${tag} - Windows PDF Translation | Windows 翻译`;
const body =
  "## Fixes\n\n- **Translation** works.  \n  See #113.\n\n## 修复\n\n- 翻译可用。";
const notes = { name, body };
const published = {
  ...notes,
  tag_name: tag,
  id: 17,
  draft: false,
  prerelease: false,
};
type Release = typeof published;
type Params = Record<string, unknown>;

function fakeGitHub(releases: Release[] = []) {
  const creates: Params[] = [];
  const updates: Params[] = [];
  const repos = {
    listReleases: () => assert.fail("Use paginated release lookup"),
    async createRelease(params: Params) {
      creates.push(params);
      return { data: { id: 42, ...params } };
    },
    async updateRelease(params: Params) {
      updates.push(params);
      return { data: { id: params.release_id, ...params } };
    },
    async getReleaseByTag(params: Params) {
      assert.deepEqual(params, { ...repo, tag });
      const match = releases.find((release) => release.tag_name === params.tag);
      assert.ok(match);
      return { data: match };
    },
    listCommits: () =>
      assert.fail("Release notes must come from the approved file"),
  };
  const api = {
    rest: { repos },
    async paginate(method: unknown, params: Params) {
      assert.equal(method, repos.listReleases);
      assert.equal(params.owner, repo.owner);
      assert.equal(params.repo, repo.repo);
      return releases;
    },
  };
  return { api, creates, updates };
}

describe("approved release metadata", function () {
  it("reads the release name from the H1 and preserves the bilingual Markdown body", function () {
    const markdown = `# ${name}\n\n${body}\n`.replaceAll("\n", "\r\n");
    assert.deepEqual(parseReleaseNotes(markdown, tag), notes);
  });

  it("preserves the approved title and one-line body without a hyphen separator", function () {
    const holidayTag = "v4.3.0";
    const name = "v4.3.0 🎄 Merry Christmas | 圣诞快乐";
    const body = "🎄 Updated the Christmas theme · 圣诞皮肤已更新。";
    assert.deepEqual(parseReleaseNotes(`# ${name}\n\n${body}\n`, holidayTag), {
      name,
      body,
    });
  });

  it("rejects missing titles, stale versions, empty notes and the scaffold fallback", function () {
    for (const markdown of [
      body,
      `# ${tag}  \n\n${body}`,
      `# v4.1.10 🎄 Merry Christmas\n\n${body}`,
      `# ${tag} -   \n\n${body}`,
      `# v4.1.10 - An unrelated release\n\n${body}`,
      `# ${name}\n\n`,
      `# ${name}\n\n_No significant changes._`,
    ]) {
      assert.throws(
        () => parseReleaseNotes(markdown, tag),
        undefined,
        markdown,
      );
    }
  });

  for (const [targetTag, prerelease] of [
    [tag, false],
    [tag + "-beta.1", true],
  ] as const) {
    it(`creates the ${targetTag} draft from approved notes regardless of commit conventions`, async function () {
      const { api, creates, updates } = fakeGitHub([
        { ...published, tag_name: "v4.0.0" },
      ]);
      const targetNotes = { name: name.replace(tag, targetTag), body };
      assert.equal(
        await prepareRelease(api, repo, targetTag, targetNotes),
        "draft",
      );
      assert.deepEqual(creates, [
        {
          ...repo,
          ...targetNotes,
          tag_name: targetTag,
          draft: true,
          prerelease,
        },
      ]);
      assert.deepEqual(updates, []);
    });
  }

  it("updates the matching stale draft without creating another release", async function () {
    const { api, creates, updates } = fakeGitHub([
      { ...published, tag_name: "v4.0.0", id: 8, draft: true },
      {
        ...published,
        name: "Old title",
        body: "_No significant changes._",
        draft: true,
      },
    ]);
    assert.equal(await prepareRelease(api, repo, tag, notes), "draft");
    assert.deepEqual(creates, []);
    assert.equal(updates.length, 1);
    const [updated] = updates;
    assert.deepEqual(
      [updated.release_id, updated.name, updated.body],
      [published.id, name, body],
    );
    assert.notEqual(updated.draft, false);
  });

  for (const draft of [true, false]) {
    const state = draft ? "draft" : "published";
    it(`leaves matching ${state} metadata untouched on retry`, async function () {
      const { api, creates, updates } = fakeGitHub([{ ...published, draft }]);
      assert.equal(await prepareRelease(api, repo, tag, notes), state);
      assert.deepEqual(creates, []);
      assert.deepEqual(updates, []);
    });
  }

  it("refuses to rewrite or verify a published release with a different title or body", async function () {
    for (const stale of [{ name: "Old title" }, { body: body + " " }]) {
      const { api, creates, updates } = fakeGitHub([
        { ...published, ...stale },
      ]);
      await assert.rejects(() => prepareRelease(api, repo, tag, notes));
      await assert.rejects(() => verifyRelease(api, repo, tag, notes));
      assert.deepEqual(creates, []);
      assert.deepEqual(updates, []);
    }
  });

  it("verifies CRLF-equivalent published notes and rejects a release still in draft", async function () {
    const crlf = { ...published, body: body.replaceAll("\n", "\r\n") };
    await verifyRelease(fakeGitHub([crlf]).api, repo, tag, notes);
    await assert.rejects(() =>
      verifyRelease(
        fakeGitHub([{ ...published, draft: true }]).api,
        repo,
        tag,
        notes,
      ),
    );
  });
});
