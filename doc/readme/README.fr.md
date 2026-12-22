<h1 align="center">
  <a href="https://visterainer.github.io/aidea-zotero/fr/"><img src="../../addon/content/icons/icon-96.png" width="72" height="72" alt="Site officiel" /></a><br />
  AIdea
</h1>

<p align="center">
  <a href="https://github.com/Visterainer/aidea-zotero/releases/latest"><img src="https://img.shields.io/github/v/release/Visterainer/aidea-zotero?label=AIdea&amp;color=1463b3&amp;labelColor=26344e" alt="Dernière version d’AIdea" /></a>
  <a href="https://visterainer.github.io/aidea-zotero/guide/fr/"><img src="https://img.shields.io/badge/Zotero-7%E2%80%9310-178375?labelColor=26344e" alt="Zotero 7–10" /></a>
  <a href="https://github.com/Visterainer/aidea-zotero/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Visterainer/aidea-zotero/ci.yml?branch=master&amp;label=CI&amp;labelColor=26344e" alt="Compilation et tests unitaires" /></a>
</p>

<p align="center">
  <strong>Un assistant IA libre et gratuit pour Zotero</strong><br />
  Interrogez vos PDF et EPUB, vérifiez les sources et créez des PDF bilingues.
</p>

<p align="center">
  <strong><a href="https://github.com/Visterainer/aidea-zotero/releases/latest">↓ Télécharger</a></strong> ·
  <a href="#premiers-pas">Premiers pas</a> ·
  <a href="https://visterainer.github.io/aidea-zotero/guide/fr/">Guide</a><br />
  <sub>
    <a href="../../README.md">English</a>&thinsp;
    <a href="./README.zh-CN.md">简体中文</a>&thinsp;
    <a href="./README.zh-TW.md">繁體中文</a>&thinsp;
    <a href="./README.ja.md">日本語</a>&thinsp;
    <a href="./README.ko.md">한국어</a>&thinsp;
    <strong>Français</strong>
  </sub>
</p>

<p align="center">
  <a href="../../site/public/media/reader/window-chat-en-US.jpg"><img src="../../site/public/media/reader/window-chat-en-US.jpg" alt="La figure 2 d’Attention Is All You Need et, dans le volet d’AIdea, un exemple de réponse sur le facteur d’échelle." width="100%" /></a><br />
  <sub>« Pourquoi diviser par √dₖ ? » · <a href="https://arxiv.org/html/1706.03762v7#S3.SS2.SSS1"><em>Attention Is All You Need</em>, § 3.2.1</a> · Démo locale</sub>
</p>

## Premiers pas

1. **Installez AIdea.** [Téléchargez le fichier `.xpi`](https://github.com/Visterainer/aidea-zotero/releases/latest). Dans Zotero 7 à 10, ouvrez **Outils → Extensions**. Cliquez sur la roue dentée, choisissez l’installation depuis un fichier, sélectionnez le fichier téléchargé et redémarrez Zotero.
2. **Connectez un modèle.** Ouvrez un article. Dans le volet AIdea à droite, ouvrez [Paramètres → Configuration du modèle](https://visterainer.github.io/aidea-zotero/guide/fr/#installation-et-connexion-des-modèles). Utilisez un compte ChatGPT ou GitHub Copilot, une API compatible avec OpenAI ou un modèle local via Ollama ou LM Studio.
3. **Posez une question.** Sélectionnez un passage, cliquez sur **Ajouter du texte** et demandez « Sur quelle hypothèse repose cette conclusion ? » Suivez le lien de la citation pour vérifier la page du PDF ou le chapitre de l’EPUB, puis enregistrez la réponse dans une note Zotero.

## Lecture et annotations

| Fonction        | Dans Zotero                                                                                                                                                                                                      |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Citations**   | Cliquez sur les guillemets pour activer ou désactiver les citations des prochaines réponses. Les citations précédentes restent visibles.                                                                         |
| **Comparaison** | Tapez `@` pour ajouter un article, une note ou un ancien échange de la bibliothèque. Comparez deux méthodes.                                                                                                     |
| **Figures**     | [Joignez une capture d’écran](https://visterainer.github.io/aidea-zotero/guide/fr/#joindre-un-passage-un-article-une-figure-ou-un-fichier) pour faire expliquer une figure ou une équation par un modèle visuel. |
| **Traduction**  | Conservez [la traduction du passage sélectionné](../../site/public/media/reader/window-selection-en-US.jpg) dans une note ou un nouveau surlignage.                                                              |
| **Raccourcis**  | Résumez les méthodes ou les limites en un clic. Les réponses peuvent inclure du Markdown, des tableaux, du code et des formules LaTeX.                                                                           |
| **Auteurs**     | Activez les profils dans les paramètres. Faites un clic droit sur un article pour créer une note sur l’auteur correspondant, avec ses sources.                                                                   |

## Traduction intégrale des PDF

Avant la première traduction, [installez l’environnement de traduction](https://visterainer.github.io/aidea-zotero/guide/fr/#traduction-intégrale-des-pdf) dans l’onglet **Traduire**. Choisissez un **PDF traduit** ou une **édition bilingue en vis-à-vis**. Joignez le fichier à la notice Zotero ou enregistrez-le dans un dossier.

<p align="center">
  <a href="../../site/public/media/factorminer-figure-1-en-zh.png"><img src="../../site/public/media/factorminer-figure-1-en-zh.png" alt="Figure 1 de FactorMiner. À gauche, le schéma en anglais. À droite, les libellés et la légende en chinois simplifié." width="100%" /></a><br />
  <sub><em>FactorMiner</em>, fig. 1 · Anglais et chinois · <a href="../screenshots/translate_example_table.png">Tableau bilingue</a></sub>
</p>

<details>
<summary><strong>Lots, OCR et reprise</strong></summary>

- Sélectionnez plusieurs articles et [vérifiez la liste des PDF](../../site/public/media/reader/translation-en-US.jpg) avant de lancer le lot. Par défaut, AIdea crée uniquement les fichiers manquants pour les formats et emplacements choisis, ce qui préserve les traductions déjà annotées.
- AIdea corrige l’orientation des pages numérisées avant la reconnaissance de caractères (OCR). Les [options avancées](https://visterainer.github.io/aidea-zotero/guide/fr/#options-avancées-de-traduction) permettent de régler la mise en page des tableaux et la création du glossaire.
- Si la traduction est terminée mais que l’enregistrement a échoué, cliquez sur **Retry save** pour enregistrer le fichier déjà produit, même après un redémarrage de Zotero. Si vous quittez Zotero en cours de traduction, il faudra peut-être relancer la tâche.

</details>

## Modèles et confidentialité

AIdea conserve sur votre appareil l’historique des discussions et la mémoire propre à chaque bibliothèque. Le fournisseur du modèle traite le contenu envoyé, qui peut inclure le texte intégral d’un article. Il peut facturer les requêtes.

Depuis la version 4.3.1, la **traduction de la sélection** transmet par défaut le texte sélectionné seul. Vous pouvez autoriser l’envoi du contexte du document pour le modèle choisi.

L’interface est disponible en **13 langues**. La langue cible se choisit indépendamment. Si le modèle le permet, vous pouvez [régler l’effort de raisonnement](https://visterainer.github.io/aidea-zotero/guide/fr/#régler-le-raisonnement-le-contexte-et-les-consignes) séparément pour les discussions, les passages et les PDF entiers.

<details>
<summary><strong>Transférer ses discussions</strong></summary>

[Exportez une discussion ou toutes celles d’un article ou d’une bibliothèque](../../site/public/media/reader/export-en-US.jpg). Le format JSON conserve les textes et les références. Le format ZIP peut aussi inclure les captures d’écran et les fichiers ajoutés. L’importation fusionne les nouveaux messages et préserve les branches. Synchronisez les originaux séparément avec Zotero pour que les citations retrouvent les documents correspondants.

</details>

## Aide et développement

[Site du projet](https://visterainer.github.io/aidea-zotero/fr/) · [Dépannage](https://visterainer.github.io/aidea-zotero/guide/fr/#dépannage) · [Signaler un bug](https://github.com/Visterainer/aidea-zotero/issues/new?template=bug_report.yml) · [Proposer une fonctionnalité](https://github.com/Visterainer/aidea-zotero/issues/new?template=feature_request.yml) · [Notes de version](https://github.com/Visterainer/aidea-zotero/releases)

<details>
<summary><strong>Compilation et tests unitaires</strong></summary>

Avec Node.js 24 et npm, exécutez ces commandes à la racine du dépôt.

```sh
npm ci
npm run build
npm run test:unit
```

Le fichier d’installation se trouve dans `.scaffold/build/`. Consultez le [code source](../../src/) et les [tests](../../test/).

</details>

## Évolution des étoiles

<p align="center">
  <a href="https://www.star-history.com/?repos=Visterainer%2Faidea-zotero&amp;type=date&amp;legend=top-left">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=visterainer%2Faidea-zotero&amp;type=Date&amp;theme=dark" />
      <img src="https://api.star-history.com/svg?repos=visterainer%2Faidea-zotero&amp;type=Date" alt="Nombre d’étoiles du dépôt AIdea sur GitHub au fil du temps" width="680" />
    </picture>
  </a>
</p>

---

[AGPL-3.0-or-later](../../LICENSE) · Projet dérivé de [llm-for-zotero](https://github.com/yilewang/llm-for-zotero) de Yile Wang · [Mentions des tiers](../../THIRD_PARTY_NOTICES.md)
