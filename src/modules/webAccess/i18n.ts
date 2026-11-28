import type { PanelLang } from "../contextPanel/languages";

export type PanelI18nWebKeys = {
  webAccessTitle: string;
  webAccessModeOff: string;
  webAccessModeAuto: string;
  webAccessModeAcademic: string;
  webAccessModeOffHint: string;
  webAccessModeAutoHint: string;
  webAccessModeAcademicHint: string;
  webSearching: string;
  webDegradedOffline: string;
  webFoundSources: (count: number) => string;
  webSourcesTitle: (count: number) => string;
  webSourcesExpandAll: (count: number) => string;
  webSourcesCollapse: string;
  webCardPreview: string;
  webCardCopyLink: string;
  webCardOpenInBrowser: string;
  webCardSwitchToLink: string;
  webCardSwitchToCard: string;
  webCardLoginHint: string;
};

export type WebAccessSettingsCopy = {
  sectionTitle: string;
  sectionHint: string;
  linkCardsLabel: string;
  linkCardsHint: string;
  readPastedUrlsLabel: string;
  readPastedUrlsHint: string;
  jinaFallbackLabel: string;
  jinaFallbackHint: string;
  providerLabel: string;
  providerAuto: string;
  providerSerper: string;
  providerTavily: string;
  providerBocha: string;
  providerBrave: string;
  providerSearxng: string;
  apiKeyLabel: string;
  apiKeyPlaceholder: string;
  searxngUrlLabel: string;
  searxngUrlPlaceholder: string;
};

export const PANEL_I18N_WEB: Record<PanelLang, PanelI18nWebKeys> = {
  "en-US": {
    webAccessTitle: "Web Access",
    webAccessModeOff: "Off",
    webAccessModeAuto: "Auto (Academic + Web)",
    webAccessModeAcademic: "Academic + Wiki only",
    webAccessModeOffHint: "Use local Zotero papers only",
    webAccessModeAutoHint:
      "Zero-config academic & web search (OpenAlex, arXiv, Crossref, Wiki, Web / native search)",
    webAccessModeAcademicHint:
      "Search OpenAlex, arXiv, Crossref, and Wikipedia only",
    webSearching: "Searching online sources...",
    webDegradedOffline:
      "Online search unavailable; continuing with local context",
    webFoundSources: (n) => `Loaded ${n} online source${n === 1 ? "" : "s"}`,
    webSourcesTitle: (n) => `Web Sources & Links (${n})`,
    webSourcesExpandAll: (n) => `Show all (${n})`,
    webSourcesCollapse: "Collapse",
    webCardPreview: "Preview summary",
    webCardCopyLink: "Copy link",
    webCardOpenInBrowser: "Open in browser",
    webCardSwitchToLink: "Show as link",
    webCardSwitchToCard: "Show as card",
    webCardLoginHint: "Requires login to preview — click to open in browser",
  },
  "zh-CN": {
    webAccessTitle: "联网搜索",
    webAccessModeOff: "关闭",
    webAccessModeAuto: "自动（学术 + 全网）",
    webAccessModeAcademic: "仅学术 + 百科",
    webAccessModeOffHint: "仅使用本地 Zotero 文献上下文",
    webAccessModeAutoHint:
      "免配置自动兼顾学术与全网（OpenAlex、arXiv、Crossref、维基百科、全网/原生搜索）",
    webAccessModeAcademicHint: "仅检索 OpenAlex、arXiv、Crossref 与维基百科",
    webSearching: "正在联网检索来源...",
    webDegradedOffline: "联网检索暂不可用，已使用本地上下文继续回答",
    webFoundSources: (n) => `已获取 ${n} 条在线来源`,
    webSourcesTitle: (n) => `参考来源与链接 (${n})`,
    webSourcesExpandAll: (n) => `展开全部 (${n})`,
    webSourcesCollapse: "收起",
    webCardPreview: "预览摘要",
    webCardCopyLink: "复制链接",
    webCardOpenInBrowser: "在浏览器打开",
    webCardSwitchToLink: "切换为普通链接",
    webCardSwitchToCard: "切换为卡片视图",
    webCardLoginHint: "该页面需登录后查看正文，点击直接打开",
  },
  "zh-TW": {
    webAccessTitle: "聯網搜尋",
    webAccessModeOff: "關閉",
    webAccessModeAuto: "自動（學術 + 全網）",
    webAccessModeAcademic: "僅學術 + 百科",
    webAccessModeOffHint: "僅使用本機 Zotero 文獻上下文",
    webAccessModeAutoHint:
      "免設定自動兼顧學術與全網（OpenAlex、arXiv、Crossref、維基百科、全網/原生搜尋）",
    webAccessModeAcademicHint: "僅檢索 OpenAlex、arXiv、Crossref 與維基百科",
    webSearching: "正在聯網檢索來源...",
    webDegradedOffline: "聯網檢索暫不可用，已使用本機上下文繼續回答",
    webFoundSources: (n) => `已取得 ${n} 筆線上來源`,
    webSourcesTitle: (n) => `參考來源與連結 (${n})`,
    webSourcesExpandAll: (n) => `展開全部 (${n})`,
    webSourcesCollapse: "收合",
    webCardPreview: "預覽摘要",
    webCardCopyLink: "複製連結",
    webCardOpenInBrowser: "在瀏覽器開啟",
    webCardSwitchToLink: "切換為一般連結",
    webCardSwitchToCard: "切換為卡片檢視",
    webCardLoginHint: "此頁面需登入後檢視內容，點擊直接開啟",
  },
  "ja-JP": {
    webAccessTitle: "Web検索",
    webAccessModeOff: "オフ",
    webAccessModeAuto: "自動（学術 + Web）",
    webAccessModeAcademic: "学術 + Wiki のみ",
    webAccessModeOffHint: "ローカルの Zotero 文献のみを使用",
    webAccessModeAutoHint:
      "設定不要で学術・Web検索を自動併用（OpenAlex、arXiv、Crossref、Wikipedia 等）",
    webAccessModeAcademicHint: "OpenAlex、arXiv、Crossref、Wikipedia のみ検索",
    webSearching: "オンラインソースを検索中...",
    webDegradedOffline: "Web検索を利用できないためローカル文脈で続行します",
    webFoundSources: (n) => `${n} 件のオンラインソースを取得`,
    webSourcesTitle: (n) => `参照ソース・リンク (${n})`,
    webSourcesExpandAll: (n) => `すべて表示 (${n})`,
    webSourcesCollapse: "折りたたむ",
    webCardPreview: "要約をプレビュー",
    webCardCopyLink: "リンクをコピー",
    webCardOpenInBrowser: "ブラウザで開く",
    webCardSwitchToLink: "リンク表示に切替",
    webCardSwitchToCard: "カード表示に切替",
    webCardLoginHint: "ログインが必要なページです（クリックして開く）",
  },
  "ko-KR": {
    webAccessTitle: "웹 검색",
    webAccessModeOff: "끄기",
    webAccessModeAuto: "자동 (학술 + 웹)",
    webAccessModeAcademic: "학술 + 위키만",
    webAccessModeOffHint: "로컬 Zotero 문헌만 사용",
    webAccessModeAutoHint:
      "별도 설정 없이 학술 및 웹 검색 자동 활용 (OpenAlex, arXiv, Crossref, 위키 등)",
    webAccessModeAcademicHint: "OpenAlex, arXiv, Crossref, 위키백과만 검색",
    webSearching: "온라인 출처 검색 중...",
    webDegradedOffline: "온라인 검색 불가 — 로컬 문맥으로 계속 답변합니다",
    webFoundSources: (n) => `온라인 출처 ${n}건 불러옴`,
    webSourcesTitle: (n) => `참고 출처 및 링크 (${n})`,
    webSourcesExpandAll: (n) => `모두 보기 (${n})`,
    webSourcesCollapse: "접기",
    webCardPreview: "요약 미리보기",
    webCardCopyLink: "링크 복사",
    webCardOpenInBrowser: "브라우저에서 열기",
    webCardSwitchToLink: "링크로 보기",
    webCardSwitchToCard: "카드로 보기",
    webCardLoginHint: "로그인이 필요한 페이지입니다 — 클릭하여 열기",
  },
  "fr-FR": {
    webAccessTitle: "Accès Web",
    webAccessModeOff: "Désactivé",
    webAccessModeAuto: "Auto (Académique + Web)",
    webAccessModeAcademic: "Académique + Wiki",
    webAccessModeOffHint: "Utiliser uniquement vos documents Zotero locaux",
    webAccessModeAutoHint:
      "Recherche académique et Web sans configuration (OpenAlex, arXiv, Crossref, Wiki, Web)",
    webAccessModeAcademicHint:
      "Rechercher uniquement sur OpenAlex, arXiv, Crossref et Wikipédia",
    webSearching: "Recherche en ligne...",
    webDegradedOffline:
      "Recherche en ligne indisponible ; poursuite avec le contexte local",
    webFoundSources: (n) => `${n} source${n > 1 ? "s" : ""} en ligne`,
    webSourcesTitle: (n) => `Sources et liens (${n})`,
    webSourcesExpandAll: (n) => `Tout afficher (${n})`,
    webSourcesCollapse: "Réduire",
    webCardPreview: "Aperçu",
    webCardCopyLink: "Copier le lien",
    webCardOpenInBrowser: "Ouvrir dans le navigateur",
    webCardSwitchToLink: "Afficher en lien",
    webCardSwitchToCard: "Afficher en carte",
    webCardLoginHint: "Connexion requise pour l'aperçu — cliquer pour ouvrir",
  },
  "de-DE": {
    webAccessTitle: "Webzugriff",
    webAccessModeOff: "Aus",
    webAccessModeAuto: "Auto (Wissenschaft + Web)",
    webAccessModeAcademic: "Nur Wissenschaft + Wiki",
    webAccessModeOffHint: "Nur lokale Zotero-Dokumente verwenden",
    webAccessModeAutoHint:
      "Konfigurationsfreie Wissenschafts- und Websuche (OpenAlex, arXiv, Crossref, Wiki, Web)",
    webAccessModeAcademicHint:
      "Nur in OpenAlex, arXiv, Crossref und Wikipedia suchen",
    webSearching: "Online-Quellen werden gesucht...",
    webDegradedOffline:
      "Online-Suche nicht verfügbar; lokaler Kontext wird verwendet",
    webFoundSources: (n) => `${n} Online-Quelle${n === 1 ? "" : "n"} geladen`,
    webSourcesTitle: (n) => `Quellen & Links (${n})`,
    webSourcesExpandAll: (n) => `Alle anzeigen (${n})`,
    webSourcesCollapse: "Einklappen",
    webCardPreview: "Vorschau",
    webCardCopyLink: "Link kopieren",
    webCardOpenInBrowser: "Im Browser öffnen",
    webCardSwitchToLink: "Als Link anzeigen",
    webCardSwitchToCard: "Als Karte anzeigen",
    webCardLoginHint: "Anmeldung erforderlich — zum Öffnen klicken",
  },
  "es-ES": {
    webAccessTitle: "Acceso Web",
    webAccessModeOff: "Desactivado",
    webAccessModeAuto: "Auto (Académico + Web)",
    webAccessModeAcademic: "Solo Académico + Wiki",
    webAccessModeOffHint: "Usar solo documentos locales de Zotero",
    webAccessModeAutoHint:
      "Búsqueda académica y web sin configuración (OpenAlex, arXiv, Crossref, Wiki, Web)",
    webAccessModeAcademicHint:
      "Buscar solo en OpenAlex, arXiv, Crossref y Wikipedia",
    webSearching: "Buscando fuentes en línea...",
    webDegradedOffline:
      "Búsqueda en línea no disponible; continuando con contexto local",
    webFoundSources: (n) => `${n} fuente${n === 1 ? "" : "s"} en línea`,
    webSourcesTitle: (n) => `Fuentes y enlaces (${n})`,
    webSourcesExpandAll: (n) => `Ver todo (${n})`,
    webSourcesCollapse: "Contraer",
    webCardPreview: "Vista previa",
    webCardCopyLink: "Copiar enlace",
    webCardOpenInBrowser: "Abrir en el navegador",
    webCardSwitchToLink: "Ver como enlace",
    webCardSwitchToCard: "Ver como tarjeta",
    webCardLoginHint: "Requiere inicio de sesión — haz clic para abrir",
  },
  "ru-RU": {
    webAccessTitle: "Веб-поиск",
    webAccessModeOff: "Выкл",
    webAccessModeAuto: "Авто (Наука + Веб)",
    webAccessModeAcademic: "Только наука + Вики",
    webAccessModeOffHint: "Использовать только локальные документы Zotero",
    webAccessModeAutoHint:
      "Поиск по научным базам и вебу без настройки (OpenAlex, arXiv, Crossref, Вики, Веб)",
    webAccessModeAcademicHint:
      "Искать только в OpenAlex, arXiv, Crossref и Википедии",
    webSearching: "Поиск онлайн-источников...",
    webDegradedOffline:
      "Веб-поиск недоступен; продолжаем с локальным контекстом",
    webFoundSources: (n) => `Загружено источников: ${n}`,
    webSourcesTitle: (n) => `Источники и ссылки (${n})`,
    webSourcesExpandAll: (n) => `Показать все (${n})`,
    webSourcesCollapse: "Свернуть",
    webCardPreview: "Предпросмотр",
    webCardCopyLink: "Копировать ссылку",
    webCardOpenInBrowser: "Открыть в браузере",
    webCardSwitchToLink: "Показать ссылкой",
    webCardSwitchToCard: "Показать карточкой",
    webCardLoginHint: "Требуется вход — нажмите, чтобы открыть",
  },
  "pt-BR": {
    webAccessTitle: "Acesso à Web",
    webAccessModeOff: "Desativado",
    webAccessModeAuto: "Auto (Acadêmico + Web)",
    webAccessModeAcademic: "Apenas Acadêmico + Wiki",
    webAccessModeOffHint: "Usar apenas documentos locais do Zotero",
    webAccessModeAutoHint:
      "Pesquisa acadêmica e web sem configuração (OpenAlex, arXiv, Crossref, Wiki, Web)",
    webAccessModeAcademicHint:
      "Pesquisar apenas em OpenAlex, arXiv, Crossref e Wikipédia",
    webSearching: "Buscando fontes online...",
    webDegradedOffline:
      "Busca online indisponível; continuando com o contexto local",
    webFoundSources: (n) => `${n} fonte${n === 1 ? "" : "s"} online`,
    webSourcesTitle: (n) => `Fontes e links (${n})`,
    webSourcesExpandAll: (n) => `Mostrar tudo (${n})`,
    webSourcesCollapse: "Recolher",
    webCardPreview: "Pré-visualizar",
    webCardCopyLink: "Copiar link",
    webCardOpenInBrowser: "Abrir no navegador",
    webCardSwitchToLink: "Mostrar como link",
    webCardSwitchToCard: "Mostrar como cartão",
    webCardLoginHint: "Requer login para prévia — clique para abrir",
  },
  "ar-SA": {
    webAccessTitle: "البحث عبر الويب",
    webAccessModeOff: "إيقاف",
    webAccessModeAuto: "تلقائي (أكاديمي + ويب)",
    webAccessModeAcademic: "أكاديمي + ويكيبيديا فقط",
    webAccessModeOffHint: "استخدام مستندات Zotero المحلية فقط",
    webAccessModeAutoHint:
      "بحث أكاديمي وعلى الويب دون إعداد (OpenAlex وarXiv وCrossref وويكيبيديا)",
    webAccessModeAcademicHint:
      "البحث في OpenAlex وarXiv وCrossref وويكيبيديا فقط",
    webSearching: "جارٍ البحث في المصادر عبر الإنترنت...",
    webDegradedOffline: "البحث عبر الإنترنت غير متاح؛ المتابعة بالسياق المحلي",
    webFoundSources: (n) => `تم تحميل ${n} من المصادر`,
    webSourcesTitle: (n) => `المصادر والروابط (${n})`,
    webSourcesExpandAll: (n) => `عرض الكل (${n})`,
    webSourcesCollapse: "طي",
    webCardPreview: "معاينة الملخص",
    webCardCopyLink: "نسخ الرابط",
    webCardOpenInBrowser: "فتح في المتصفح",
    webCardSwitchToLink: "عرض كرابط",
    webCardSwitchToCard: "عرض كبطاقة",
    webCardLoginHint: "يتطلب تسجيل الدخول للمعاينة — انقر للفتح",
  },
  "fa-IR": {
    webAccessTitle: "دسترسی وب",
    webAccessModeOff: "خاموش",
    webAccessModeAuto: "خودکار (علمی + وب)",
    webAccessModeAcademic: "فقط علمی + ویکی",
    webAccessModeOffHint: "فقط از اسناد محلی زوترو استفاده شود",
    webAccessModeAutoHint:
      "جست‌وجوی علمی و وب بدون نیاز به تنظیم (OpenAlex، arXiv، Crossref، ویکی‌پدیا)",
    webAccessModeAcademicHint:
      "جست‌وجو فقط در OpenAlex، arXiv، Crossref و ویکی‌پدیا",
    webSearching: "در حال جست‌وجوی منابع آنلاین...",
    webDegradedOffline: "جست‌وجوی آنلاین در دسترس نیست؛ ادامه با زمینهٔ محلی",
    webFoundSources: (n) => `${n} منبع آنلاین بارگذاری شد`,
    webSourcesTitle: (n) => `منابع و پیوندها (${n})`,
    webSourcesExpandAll: (n) => `نمایش همه (${n})`,
    webSourcesCollapse: "جمع‌کردن",
    webCardPreview: "پیش‌نمایش خلاصه",
    webCardCopyLink: "کپی پیوند",
    webCardOpenInBrowser: "باز کردن در مرورگر",
    webCardSwitchToLink: "نمایش به‌صورت پیوند",
    webCardSwitchToCard: "نمایش به‌صورت کارت",
    webCardLoginHint:
      "برای پیش‌نمایش نیاز به ورود دارد — برای باز کردن کلیک کنید",
  },
  "hi-IN": {
    webAccessTitle: "वेब खोज",
    webAccessModeOff: "बंद",
    webAccessModeAuto: "ऑटो (अकादमिक + वेब)",
    webAccessModeAcademic: "केवल अकादमिक + विकी",
    webAccessModeOffHint: "केवल स्थानीय Zotero दस्तावेज़ों का उपयोग करें",
    webAccessModeAutoHint:
      "बिना कॉन्फ़िगरेशन अकादमिक और वेब खोज (OpenAlex, arXiv, Crossref, विकिपीडिया)",
    webAccessModeAcademicHint:
      "केवल OpenAlex, arXiv, Crossref और विकिपीडिया में खोजें",
    webSearching: "ऑनलाइन स्रोत खोजे जा रहे हैं...",
    webDegradedOffline: "ऑनलाइन खोज उपलब्ध नहीं है; स्थानीय संदर्भ के साथ जारी",
    webFoundSources: (n) => `${n} ऑनलाइन स्रोत लोड हुए`,
    webSourcesTitle: (n) => `स्रोत और लिंक (${n})`,
    webSourcesExpandAll: (n) => `सभी दिखाएँ (${n})`,
    webSourcesCollapse: "समेकें",
    webCardPreview: "सारांश पूर्वावलोकन",
    webCardCopyLink: "लिंक कॉपी करें",
    webCardOpenInBrowser: "ब्राउज़र में खोलें",
    webCardSwitchToLink: "लिंक रूप में दिखाएँ",
    webCardSwitchToCard: "कार्ड रूप में दिखाएँ",
    webCardLoginHint: "पूर्वावलोकन के लिए लॉगिन आवश्यक — खोलने हेतु क्लिक करें",
  },
};

export const WEB_ACCESS_SETTINGS_I18N: Record<
  PanelLang,
  WebAccessSettingsCopy
> = {
  "en-US": {
    sectionTitle: "Web Access & Link Cards",
    sectionHint:
      "Works out of the box with zero configuration for both OAuth and API Key modes. Optional search APIs can enhance broad web search.",
    linkCardsLabel: "Show link preview cards (Feishu-style)",
    linkCardsHint:
      "Render pasted URLs, standalone links, and web search citations as compact preview cards.",
    readPastedUrlsLabel: "Read pasted URLs when Web Access is enabled",
    readPastedUrlsHint:
      "Fetch clean page text or paper metadata for URLs included in your prompt.",
    jinaFallbackLabel: "Allow r.jina.ai fallback for JS-rendered pages",
    jinaFallbackHint:
      "Optional: when local HTML extraction is empty, fetch readable text via r.jina.ai (no key required, 20 req/min).",
    providerLabel: "Optional Web Search Provider",
    providerAuto:
      "Auto — Zero-Config (Native / OpenAlex + arXiv + Crossref + Wiki + Web)",
    providerSerper: "Serper (Google Search & Google Scholar API)",
    providerTavily: "Tavily Search API",
    providerBocha: "Bocha Web Search (Chinese optimized)",
    providerBrave: "Brave Search API",
    providerSearxng: "Self-hosted SearXNG",
    apiKeyLabel: "Search API Key",
    apiKeyPlaceholder: "Leave empty for zero-config Auto mode",
    searxngUrlLabel: "SearXNG Base URL",
    searxngUrlPlaceholder: "http://127.0.0.1:8080",
  },
  "zh-CN": {
    sectionTitle: "联网搜索与链接卡片",
    sectionHint:
      "OAuth 与 API Key 模式均免配置开箱即用（默认自动兼顾学术源、维基与全网）；如有更高全网需求，可选填下方专业搜索源。",
    linkCardsLabel: "开启类飞书链接卡片视图",
    linkCardsHint:
      "将聊天中粘贴的链接、独立链接与联网参考来源自动渲染为紧凑预览卡片（支持飞书等登录页优雅降级）。",
    readPastedUrlsLabel: "开启联网时自动读取消息中的公开链接正文",
    readPastedUrlsHint:
      "关闭联网时仅抓轻量标题用于展示卡片；开启联网时同时提取正文或学术元数据喂给模型。",
    jinaFallbackLabel: "允许对动态 JS 网页使用 r.jina.ai 兜底读取",
    jinaFallbackHint:
      "可选：本地抓不到正文（纯前端渲染页）时，通过 r.jina.ai 提取可读文本（免 Key，限 20 次/分钟）。",
    providerLabel: "可选全网搜索源（默认免配置）",
    providerAuto:
      "自动 · 免配置（原生搜索 / OpenAlex + arXiv + Crossref + 维基 + 全网）",
    providerSerper: "Serper（同时支持 Google 搜索 + Google 学术）",
    providerTavily: "Tavily 搜索 API（每月免费 1000 次）",
    providerBocha: "博查 Bocha（中文全网搜索优化）",
    providerBrave: "Brave Search API",
    providerSearxng: "自建 SearXNG 实例",
    apiKeyLabel: "搜索 API Key",
    apiKeyPlaceholder: "留空即走免配置自动模式",
    searxngUrlLabel: "SearXNG 服务地址",
    searxngUrlPlaceholder: "http://127.0.0.1:8080",
  },
  "zh-TW": {
    sectionTitle: "聯網搜尋與連結卡片",
    sectionHint:
      "OAuth 與 API Key 模式皆可免設定開箱即用；若有更高全網需求，可選填下方專業搜尋源。",
    linkCardsLabel: "開啟類飛書連結卡片檢視",
    linkCardsHint:
      "將聊天中貼上的連結、獨立連結與聯網來源自動轉為精簡預覽卡片。",
    readPastedUrlsLabel: "開啟聯網時自動讀取訊息中的公開連結內文",
    readPastedUrlsHint:
      "關閉聯網時僅抓取輕量標題顯示卡片；開啟聯網時一併擷取內文供模型參考。",
    jinaFallbackLabel: "允許對動態 JS 網頁使用 r.jina.ai 備援讀取",
    jinaFallbackHint:
      "選用：本機擷取不到內文時透過 r.jina.ai 轉換（免 Key，每分鐘 20 次）。",
    providerLabel: "選用全網搜尋源（預設免設定）",
    providerAuto:
      "自動 · 免設定（原生搜尋 / OpenAlex + arXiv + Crossref + 維基 + 全網）",
    providerSerper: "Serper（支援 Google 搜尋 + Google 學術）",
    providerTavily: "Tavily 搜尋 API",
    providerBocha: "博查 Bocha（中文搜尋最佳化）",
    providerBrave: "Brave Search API",
    providerSearxng: "自架 SearXNG 執行個體",
    apiKeyLabel: "搜尋 API Key",
    apiKeyPlaceholder: "留空即使用免設定自動模式",
    searxngUrlLabel: "SearXNG 服務網址",
    searxngUrlPlaceholder: "http://127.0.0.1:8080",
  },
  "ja-JP": {
    sectionTitle: "Web検索とリンクカード",
    sectionHint:
      "OAuth・API Key どちらでも設定不要で利用できます。必要に応じて外部検索 API も追加できます。",
    linkCardsLabel: "リンクプレビューカードを表示",
    linkCardsHint:
      "貼り付けたURLや検索ソースをコンパクトなカードとして表示します。",
    readPastedUrlsLabel: "Web検索オン時に貼り付けたURL本文を読み取る",
    readPastedUrlsHint: "Web検索オフ時はカード用タイトルのみ取得します。",
    jinaFallbackLabel: "JS描画ページで r.jina.ai フォールバックを許可",
    jinaFallbackHint:
      "ローカル抽出が空の場合に r.jina.ai を使用します（キー不要、20回/分）。",
    providerLabel: "検索プロバイダー（任意）",
    providerAuto:
      "自動・設定不要（ネイティブ / OpenAlex + arXiv + Crossref + Wiki + Web）",
    providerSerper: "Serper (Google / Google Scholar)",
    providerTavily: "Tavily Search API",
    providerBocha: "Bocha Web Search",
    providerBrave: "Brave Search API",
    providerSearxng: "セルフホスト SearXNG",
    apiKeyLabel: "検索 API キー",
    apiKeyPlaceholder: "空欄で自動モードを使用",
    searxngUrlLabel: "SearXNG ベースURL",
    searxngUrlPlaceholder: "http://127.0.0.1:8080",
  },
  "ko-KR": {
    sectionTitle: "웹 검색 및 링크 카드",
    sectionHint:
      "OAuth와 API Key 모드 모두 별도 설정 없이 바로 사용할 수 있습니다.",
    linkCardsLabel: "링크 미리보기 카드 표시",
    linkCardsHint: "붙여넣은 URL과 검색 출처를 깔끔한 카드로 표시합니다.",
    readPastedUrlsLabel: "웹 검색 활성화 시 붙여넣은 URL 본문 읽기",
    readPastedUrlsHint:
      "웹 검색이 꺼져 있을 때는 카드용 제목만 가볍게 가져옵니다.",
    jinaFallbackLabel: "JS 렌더링 페이지에 r.jina.ai 폴백 허용",
    jinaFallbackHint:
      "로컬 추출이 비어 있을 때 r.jina.ai로 본문을 가져옵니다 (무료 20회/분).",
    providerLabel: "선택적 웹 검색 제공자",
    providerAuto:
      "자동 · 무설정 (네이티브 / OpenAlex + arXiv + Crossref + 위키 + 웹)",
    providerSerper: "Serper (Google 검색 + Google Scholar)",
    providerTavily: "Tavily Search API",
    providerBocha: "Bocha Web Search",
    providerBrave: "Brave Search API",
    providerSearxng: "자체 호스팅 SearXNG",
    apiKeyLabel: "검색 API 키",
    apiKeyPlaceholder: "비워 두면 무설정 자동 모드 사용",
    searxngUrlLabel: "SearXNG 기본 URL",
    searxngUrlPlaceholder: "http://127.0.0.1:8080",
  },
  "fr-FR": {
    sectionTitle: "Accès Web et cartes de liens",
    sectionHint:
      "Fonctionne immédiatement sans configuration en mode OAuth ou clé API.",
    linkCardsLabel: "Afficher les cartes d'aperçu des liens",
    linkCardsHint:
      "Affiche les URL collées et les sources Web sous forme de cartes compactes.",
    readPastedUrlsLabel:
      "Lire le contenu des URL collées si l'accès Web est actif",
    readPastedUrlsHint:
      "Lorsque l'accès Web est désactivé, seuls les titres des cartes sont récupérés.",
    jinaFallbackLabel: "Autoriser r.jina.ai pour les pages rendues en JS",
    jinaFallbackHint:
      "Optionnel : utilise r.jina.ai si l'extraction HTML locale est vide (20 req/min).",
    providerLabel: "Moteur de recherche Web optionnel",
    providerAuto:
      "Auto — Sans config (Natif / OpenAlex + arXiv + Crossref + Wiki + Web)",
    providerSerper: "Serper (Google Search & Google Scholar)",
    providerTavily: "Tavily Search API",
    providerBocha: "Bocha Web Search",
    providerBrave: "Brave Search API",
    providerSearxng: "Instance SearXNG auto-hébergée",
    apiKeyLabel: "Clé API de recherche",
    apiKeyPlaceholder: "Laisser vide pour le mode Auto",
    searxngUrlLabel: "URL SearXNG",
    searxngUrlPlaceholder: "http://127.0.0.1:8080",
  },
  "de-DE": {
    sectionTitle: "Webzugriff & Link-Karten",
    sectionHint: "Funktioniert ohne Konfiguration im OAuth- und API-Key-Modus.",
    linkCardsLabel: "Link-Vorschaukarten anzeigen",
    linkCardsHint:
      "Stellt eingefügte URLs und Webquellen als kompakte Karten dar.",
    readPastedUrlsLabel: "Eingefügte URLs bei aktiviertem Webzugriff lesen",
    readPastedUrlsHint:
      "Bei deaktiviertem Webzugriff werden nur Titel für Link-Karten geladen.",
    jinaFallbackLabel: "r.jina.ai-Fallback für JS-Seiten erlauben",
    jinaFallbackHint:
      "Optional: nutzt r.jina.ai, wenn lokales HTML keinen Text liefert (20 Anfr./Min).",
    providerLabel: "Optionaler Web-Suchanbieter",
    providerAuto:
      "Auto — Ohne Konfig (Nativ / OpenAlex + arXiv + Crossref + Wiki + Web)",
    providerSerper: "Serper (Google Suche & Google Scholar)",
    providerTavily: "Tavily Search API",
    providerBocha: "Bocha Web Search",
    providerBrave: "Brave Search API",
    providerSearxng: "Selbst gehostetes SearXNG",
    apiKeyLabel: "Such-API-Schlüssel",
    apiKeyPlaceholder: "Für Auto-Modus leer lassen",
    searxngUrlLabel: "SearXNG-Basis-URL",
    searxngUrlPlaceholder: "http://127.0.0.1:8080",
  },
  "es-ES": {
    sectionTitle: "Acceso Web y tarjetas de enlace",
    sectionHint:
      "Funciona sin configuración tanto en modo OAuth como con clave API.",
    linkCardsLabel: "Mostrar tarjetas de vista previa de enlaces",
    linkCardsHint:
      "Muestra las URL pegadas y fuentes web como tarjetas compactas.",
    readPastedUrlsLabel: "Leer URL pegadas cuando el Acceso Web está activo",
    readPastedUrlsHint:
      "Con el Acceso Web desactivado solo se obtienen títulos ligeros para tarjetas.",
    jinaFallbackLabel: "Permitir respaldo r.jina.ai para páginas JS",
    jinaFallbackHint:
      "Opcional: usa r.jina.ai si la extracción HTML local queda vacía (20 req/min).",
    providerLabel: "Proveedor de búsqueda web opcional",
    providerAuto:
      "Auto — Sin config (Nativo / OpenAlex + arXiv + Crossref + Wiki + Web)",
    providerSerper: "Serper (Google Search y Google Scholar)",
    providerTavily: "Tavily Search API",
    providerBocha: "Bocha Web Search",
    providerBrave: "Brave Search API",
    providerSearxng: "SearXNG autoalojado",
    apiKeyLabel: "Clave API de búsqueda",
    apiKeyPlaceholder: "Dejar vacío para modo automático",
    searxngUrlLabel: "URL base de SearXNG",
    searxngUrlPlaceholder: "http://127.0.0.1:8080",
  },
  "ru-RU": {
    sectionTitle: "Веб-поиск и карточки ссылок",
    sectionHint:
      "Работает без настройки как в режиме OAuth, так и с API-ключом.",
    linkCardsLabel: "Показывать карточки предпросмотра ссылок",
    linkCardsHint:
      "Преобразует вставленные ссылки и веб-источники в компактные карточки.",
    readPastedUrlsLabel:
      "Читать текст вставленных ссылок при включённом веб-поиске",
    readPastedUrlsHint:
      "При выключенном веб-поиске загружаются только заголовки карточек.",
    jinaFallbackLabel: "Разрешить r.jina.ai для JS-страниц",
    jinaFallbackHint:
      "Опционально: использовать r.jina.ai, если локальный парсер не извлёк текст.",
    providerLabel: "Дополнительный провайдер поиска",
    providerAuto:
      "Авто — без настройки (Native / OpenAlex + arXiv + Crossref + Вики + Веб)",
    providerSerper: "Serper (Google Поиск и Google Академия)",
    providerTavily: "Tavily Search API",
    providerBocha: "Bocha Web Search",
    providerBrave: "Brave Search API",
    providerSearxng: "Свой сервер SearXNG",
    apiKeyLabel: "API-ключ поиска",
    apiKeyPlaceholder: "Оставьте пустым для режима Авто",
    searxngUrlLabel: "URL SearXNG",
    searxngUrlPlaceholder: "http://127.0.0.1:8080",
  },
  "pt-BR": {
    sectionTitle: "Acesso à Web e cartões de link",
    sectionHint: "Funciona sem configuração nos modos OAuth e API Key.",
    linkCardsLabel: "Exibir cartões de prévia de links",
    linkCardsHint:
      "Renderiza URLs coladas e fontes da web como cartões compactos.",
    readPastedUrlsLabel: "Ler conteúdo de URLs coladas com Acesso à Web ativo",
    readPastedUrlsHint:
      "Com Acesso à Web desativado, apenas títulos leves são carregados para os cartões.",
    jinaFallbackLabel: "Permitir fallback r.jina.ai para páginas JS",
    jinaFallbackHint:
      "Opcional: usa r.jina.ai quando a extração HTML local ficar vazia (20 req/min).",
    providerLabel: "Provedor de busca web opcional",
    providerAuto:
      "Auto — Sem config (Nativo / OpenAlex + arXiv + Crossref + Wiki + Web)",
    providerSerper: "Serper (Google Busca & Google Acadêmico)",
    providerTavily: "Tavily Search API",
    providerBocha: "Bocha Web Search",
    providerBrave: "Brave Search API",
    providerSearxng: "SearXNG auto-hospedado",
    apiKeyLabel: "Chave API de busca",
    apiKeyPlaceholder: "Deixe vazio para o modo Automático",
    searxngUrlLabel: "URL base do SearXNG",
    searxngUrlPlaceholder: "http://127.0.0.1:8080",
  },
  "ar-SA": {
    sectionTitle: "الوصول إلى الويب وبطاقات الروابط",
    sectionHint: "يعمل فورًا دون إعداد في وضعي OAuth ومفتاح API.",
    linkCardsLabel: "عرض بطاقات معاينة الروابط",
    linkCardsHint: "عرض الروابط الملصقة ومصادر الويب كبطاقات معاينة مضغوطة.",
    readPastedUrlsLabel: "قراءة محتوى الروابط عند تفعيل البحث عبر الويب",
    readPastedUrlsHint:
      "عند إيقاف البحث عبر الويب يتم جلب العناوين الخفيفة للبطاقات فقط.",
    jinaFallbackLabel: "السماح باستخدام r.jina.ai للصفحات المعتمدة على JS",
    jinaFallbackHint:
      "اختياري: استخدام r.jina.ai عند عدم استخراج نص محليًا (20 طلب/دقيقة).",
    providerLabel: "مزود بحث ويب اختياري",
    providerAuto:
      "تلقائي دون إعداد (OpenAlex + arXiv + Crossref + ويكيبيديا + ويب)",
    providerSerper: "Serper (بحث Google وGoogle Scholar)",
    providerTavily: "Tavily Search API",
    providerBocha: "Bocha Web Search",
    providerBrave: "Brave Search API",
    providerSearxng: "خادم SearXNG ذاتي الاستضافة",
    apiKeyLabel: "مفتاح API للبحث",
    apiKeyPlaceholder: "اتركه فارغًا للوضع التلقائي",
    searxngUrlLabel: "عنوان SearXNG",
    searxngUrlPlaceholder: "http://127.0.0.1:8080",
  },
  "fa-IR": {
    sectionTitle: "دسترسی وب و کارت‌های پیوند",
    sectionHint:
      "در هر دو حالت OAuth و کلید API بدون نیاز به پیکربندی کار می‌کند.",
    linkCardsLabel: "نمایش کارت‌های پیش‌نمایش پیوند",
    linkCardsHint:
      "نمایش پیوندهای جای‌گذاری‌شده و منابع وب به‌صورت کارت‌های فشرده.",
    readPastedUrlsLabel: "خواندن متن پیوندها هنگام فعال بودن دسترسی وب",
    readPastedUrlsHint:
      "وقتی دسترسی وب خاموش است فقط عنوان سبک برای کارت دریافت می‌شود.",
    jinaFallbackLabel: "اجازهٔ استفاده از r.jina.ai برای صفحات JS",
    jinaFallbackHint:
      "اختیاری: در صورت خالی بودن استخراج محلی، استفاده از r.jina.ai (۲۰ درخواست/دقیقه).",
    providerLabel: "موتور جست‌وجوی وب اختیاری",
    providerAuto: "خودکار بدون تنظیم (OpenAlex + arXiv + Crossref + ویکی + وب)",
    providerSerper: "Serper (جست‌وجوی گوگل و گوگل اسکالر)",
    providerTavily: "Tavily Search API",
    providerBocha: "Bocha Web Search",
    providerBrave: "Brave Search API",
    providerSearxng: "سرور شخصی SearXNG",
    apiKeyLabel: "کلید API جست‌وجو",
    apiKeyPlaceholder: "برای حالت خودکار خالی بگذارید",
    searxngUrlLabel: "نشانی SearXNG",
    searxngUrlPlaceholder: "http://127.0.0.1:8080",
  },
  "hi-IN": {
    sectionTitle: "वेब एक्सेस और लिंक कार्ड",
    sectionHint:
      "OAuth और API Key दोनों मोड में बिना किसी सेटअप के तुरंत काम करता है।",
    linkCardsLabel: "लिंक पूर्वावलोकन कार्ड दिखाएँ",
    linkCardsHint:
      "पेस्ट किए गए URL और वेब स्रोतों को कॉम्पैक्ट कार्ड के रूप में दिखाएँ।",
    readPastedUrlsLabel: "वेब एक्सेस चालू होने पर पेस्ट किए URL पढ़ें",
    readPastedUrlsHint:
      "वेब एक्सेस बंद रहने पर केवल कार्ड शीर्षक लोड किया जाता है।",
    jinaFallbackLabel: "JS पेजों के लिए r.jina.ai फ़ॉलबैक अनुमति दें",
    jinaFallbackHint:
      "वैकल्पिक: स्थानीय HTML खाली होने पर r.jina.ai से टेक्स्ट लाएँ (20 req/min)।",
    providerLabel: "वैकल्पिक वेब खोज प्रदाता",
    providerAuto:
      "ऑटो — शून्य सेटअप (Native / OpenAlex + arXiv + Crossref + विकी + वेब)",
    providerSerper: "Serper (Google Search और Google Scholar)",
    providerTavily: "Tavily Search API",
    providerBocha: "Bocha Web Search",
    providerBrave: "Brave Search API",
    providerSearxng: "स्व-होस्टेड SearXNG",
    apiKeyLabel: "खोज API कुंजी",
    apiKeyPlaceholder: "ऑटो मोड के लिए खाली छोड़ें",
    searxngUrlLabel: "SearXNG बेस URL",
    searxngUrlPlaceholder: "http://127.0.0.1:8080",
  },
};

export function getWebAccessSettingsCopy(
  lang: PanelLang,
): WebAccessSettingsCopy {
  return WEB_ACCESS_SETTINGS_I18N[lang] || WEB_ACCESS_SETTINGS_I18N["en-US"];
}
