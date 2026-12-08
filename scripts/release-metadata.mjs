import { readFileSync } from "node:fs";

export function parseReleaseNotes(markdown, tag) {
  const [heading, blank, ...lines] = markdown
    .replaceAll("\r\n", "\n")
    .split("\n");
  const prefix = `# ${tag} `;
  const title = heading.slice(prefix.length).trim();
  if (!heading.startsWith(prefix) || !title || title === "-" || blank !== "") {
    throw new Error(
      `Start .github/release_notes.md with "${prefix}<title>" or "${prefix}- <title>" and a blank line`,
    );
  }
  const body = lines.join("\n").replace(/\n$/, "");
  if (!body.trim() || body.trim() === "_No significant changes._") {
    throw new Error(
      "Missing approved release body in .github/release_notes.md",
    );
  }
  return { name: heading.slice(2), body };
}

export function readReleaseNotes(tag) {
  const { version } = JSON.parse(readFileSync("package.json", "utf8"));
  if (
    !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version) ||
    tag !== `v${version}`
  ) {
    throw new Error(
      `Release tag ${tag} does not match package version ${version}`,
    );
  }
  return parseReleaseNotes(
    readFileSync(".github/release_notes.md", "utf8"),
    tag,
  );
}

function matches(release, notes) {
  return (
    release.name === notes.name &&
    release.body?.replaceAll("\r\n", "\n") === notes.body
  );
}

export async function prepareRelease(api, repo, tag, notes) {
  // The get-by-tag endpoint can miss drafts. Include drafts left by a failed upload.
  const releases = await api.paginate(api.rest.repos.listReleases, {
    ...repo,
    per_page: 100,
  });
  const candidates = releases.filter((release) => release.tag_name === tag);
  if (candidates.length > 1)
    throw new Error(`Multiple releases found for ${tag}`);
  const [release] = candidates;
  if (!release) {
    await api.rest.repos.createRelease({
      ...repo,
      tag_name: tag,
      draft: true,
      prerelease: tag.includes("-"),
      ...notes,
    });
  } else if (!release.draft) {
    if (!matches(release, notes))
      throw new Error(
        `Published ${tag} differs from the approved release notes`,
      );
    return "published";
  } else if (!matches(release, notes)) {
    await api.rest.repos.updateRelease({
      ...repo,
      release_id: release.id,
      ...notes,
    });
  }
  return "draft";
}

export async function verifyRelease(api, repo, tag, notes) {
  const { data } = await api.rest.repos.getReleaseByTag({ ...repo, tag });
  if (data.draft || data.tag_name !== tag || !matches(data, notes)) {
    throw new Error(
      `Published ${tag} does not match the approved title and body`,
    );
  }
}
