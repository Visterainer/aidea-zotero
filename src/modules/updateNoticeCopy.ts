import type { PanelLang } from "./contextPanel/languages";

type NoticeItem = { label: string; text: string };
type UpdateNoticeCopy = {
  eyebrow: string;
  subject: string;
  lead: string;
  alsoLabel: string;
  items: [NoticeItem, NoticeItem];
  restart: string;
  confirm: string;
  close: string;
};

export const UPDATE_NOTICE_COPY: Record<PanelLang, UpdateNoticeCopy> = {
  "en-US": {
    eyebrow: "Update",
    subject: "Zotero 11 compatibility fix",
    lead: "After you upgrade to Zotero 11, AIdea is no longer disabled by its version limit.",
    alsoLabel: "This update includes",
    items: [
      {
        label: "Compatibility",
        text: "AIdea now supports Zotero 7–11.",
      },
      {
        label: "Existing settings",
        text: "You don’t need to set up your models or API keys again.",
      },
    ],
    restart: "We recommend restarting Zotero after updating AIdea.",
    confirm: "Got it",
    close: "Close update notice",
  },
  "zh-CN": {
    eyebrow: "更新提示",
    subject: "Zotero 11 兼容性修复",
    lead: "升级到 Zotero 11 后，AIdea 不再因版本限制被停用。",
    alsoLabel: "本次更新",
    items: [
      {
        label: "插件兼容性",
        text: "现在支持 Zotero 7–11。",
      },
      {
        label: "已有设置",
        text: "无需重新配置模型或 API 密钥。",
      },
    ],
    restart: "建议更新后重启 Zotero。",
    confirm: "知道了",
    close: "关闭更新提示",
  },
  "zh-TW": {
    eyebrow: "更新提示",
    subject: "Zotero 11 相容性修正",
    lead: "升級至 Zotero 11 後，AIdea 不再因版本限制而停用。",
    alsoLabel: "本次更新",
    items: [
      {
        label: "外掛程式相容性",
        text: "現已支援 Zotero 7–11。",
      },
      {
        label: "現有設定",
        text: "無須重新設定模型或 API 金鑰。",
      },
    ],
    restart: "建議更新後重新啟動 Zotero。",
    confirm: "知道了",
    close: "關閉更新提示",
  },
  "ja-JP": {
    eyebrow: "更新のお知らせ",
    subject: "Zotero 11 との互換性を修正",
    lead: "Zotero 11 にアップグレードしても、バージョン制限によって AIdea が無効になることはありません。",
    alsoLabel: "今回の更新",
    items: [
      {
        label: "互換性",
        text: "Zotero 7～11 に対応しました。",
      },
      {
        label: "現在の設定",
        text: "モデルや API キーの再設定は不要です。",
      },
    ],
    restart: "更新後は Zotero の再起動をおすすめします。",
    confirm: "了解",
    close: "更新のお知らせを閉じる",
  },
  "ko-KR": {
    eyebrow: "업데이트 안내",
    subject: "Zotero 11 호환성 수정",
    lead: "Zotero 11로 업그레이드해도 버전 제한으로 AIdea가 비활성화되지 않습니다.",
    alsoLabel: "이번 업데이트",
    items: [
      {
        label: "호환성",
        text: "이제 Zotero 7–11을 지원합니다.",
      },
      {
        label: "기존 설정",
        text: "모델이나 API 키를 다시 설정할 필요가 없습니다.",
      },
    ],
    restart: "업데이트 후 Zotero를 다시 시작하는 것이 좋습니다.",
    confirm: "확인",
    close: "업데이트 안내 닫기",
  },
  "fr-FR": {
    eyebrow: "Mise à jour",
    subject: "Compatibilité avec Zotero 11",
    lead: "La mise à niveau vers Zotero 11 ne désactive plus AIdea à cause de la limite de version.",
    alsoLabel: "Cette mise à jour comprend",
    items: [
      {
        label: "Compatibilité",
        text: "AIdea prend désormais en charge Zotero 7 à 11.",
      },
      {
        label: "Paramètres existants",
        text: "Vous n’avez pas à reconfigurer vos modèles ni vos clés API.",
      },
    ],
    restart: "Nous vous conseillons de redémarrer Zotero après la mise à jour.",
    confirm: "Compris",
    close: "Fermer l’avis de mise à jour",
  },
  "de-DE": {
    eyebrow: "Update",
    subject: "Kompatibilität mit Zotero 11",
    lead: "Beim Upgrade auf Zotero 11 wird AIdea nicht mehr wegen der Versionsbeschränkung deaktiviert.",
    alsoLabel: "Dieses Update enthält",
    items: [
      {
        label: "Kompatibilität",
        text: "AIdea unterstützt jetzt Zotero 7 bis 11.",
      },
      {
        label: "Bisherige Einstellungen",
        text: "Modelle und API-Schlüssel müssen nicht neu eingerichtet werden.",
      },
    ],
    restart: "Wir empfehlen, Zotero nach dem Update neu zu starten.",
    confirm: "Verstanden",
    close: "Update-Hinweis schließen",
  },
  "es-ES": {
    eyebrow: "Actualización",
    subject: "Compatibilidad con Zotero 11",
    lead: "Al actualizar a Zotero 11, AIdea ya no se desactiva por el límite de versión.",
    alsoLabel: "Esta actualización incluye",
    items: [
      {
        label: "Compatibilidad",
        text: "AIdea ahora es compatible con Zotero 7 a 11.",
      },
      {
        label: "Ajustes actuales",
        text: "No tienes que volver a configurar los modelos ni las claves de API.",
      },
    ],
    restart: "Recomendamos reiniciar Zotero después de actualizar AIdea.",
    confirm: "Entendido",
    close: "Cerrar aviso de actualización",
  },
  "ru-RU": {
    eyebrow: "Обновление",
    subject: "Совместимость с Zotero 11",
    lead: "После перехода на Zotero 11 AIdea больше не отключается из-за ограничения версии.",
    alsoLabel: "В этом обновлении",
    items: [
      {
        label: "Совместимость",
        text: "Теперь AIdea поддерживает Zotero 7–11.",
      },
      {
        label: "Текущие настройки",
        text: "Настраивать модели и ключи API заново не нужно.",
      },
    ],
    restart: "После обновления рекомендуем перезапустить Zotero.",
    confirm: "Понятно",
    close: "Закрыть уведомление",
  },
  "pt-BR": {
    eyebrow: "Atualização",
    subject: "Compatibilidade com o Zotero 11",
    lead: "Ao atualizar para o Zotero 11, o AIdea não é mais desativado pelo limite de versão.",
    alsoLabel: "Esta atualização inclui",
    items: [
      {
        label: "Compatibilidade",
        text: "O AIdea agora é compatível com as versões 7 a 11 do Zotero.",
      },
      {
        label: "Configurações atuais",
        text: "Não é preciso reconfigurar seus modelos nem suas chaves de API.",
      },
    ],
    restart: "Recomendamos reiniciar o Zotero após atualizar o AIdea.",
    confirm: "Entendi",
    close: "Fechar aviso de atualização",
  },
  "fa-IR": {
    eyebrow: "به‌روزرسانی",
    subject: "رفع مشکل سازگاری با Zotero 11",
    lead: "پس از ارتقا به Zotero 11، افزونهٔ AIdea دیگر به دلیل محدودیت نسخه غیرفعال نمی‌شود.",
    alsoLabel: "در این نسخه",
    items: [
      {
        label: "سازگاری",
        text: "اکنون از نسخه‌های 7 تا 11 نرم‌افزار Zotero پشتیبانی می‌شود.",
      },
      {
        label: "تنظیمات فعلی",
        text: "نیازی به تنظیم دوبارهٔ مدل‌ها یا کلیدهای API نیست.",
      },
    ],
    restart:
      "توصیه می‌کنیم پس از به‌روزرسانی، Zotero را دوباره راه‌اندازی کنید.",
    confirm: "متوجه شدم",
    close: "بستن پیام به‌روزرسانی",
  },
  "ar-SA": {
    eyebrow: "تحديث",
    subject: "إصلاح التوافق مع Zotero 11",
    lead: "بعد الترقية إلى Zotero 11، لن يتعطّل AIdea بسبب قيود الإصدار.",
    alsoLabel: "يتضمن هذا التحديث",
    items: [
      {
        label: "التوافق",
        text: "يدعم AIdea الآن إصدارات Zotero من 7 إلى 11.",
      },
      {
        label: "الإعدادات الحالية",
        text: "لا حاجة إلى إعادة إعداد النماذج أو مفاتيح API.",
      },
    ],
    restart: "نوصي بإعادة تشغيل Zotero بعد تحديث AIdea.",
    confirm: "فهمت",
    close: "إغلاق إشعار التحديث",
  },
  "hi-IN": {
    eyebrow: "अपडेट",
    subject: "Zotero 11 के साथ संगतता में सुधार",
    lead: "Zotero 11 पर अपग्रेड करने के बाद अब संस्करण सीमा के कारण AIdea बंद नहीं होगा।",
    alsoLabel: "इस अपडेट में",
    items: [
      {
        label: "संगतता",
        text: "AIdea अब Zotero 7 से 11 तक के संस्करणों के साथ काम करता है।",
      },
      {
        label: "मौजूदा सेटिंग्स",
        text: "मॉडल या API कुंजियाँ फिर से सेट करने की ज़रूरत नहीं है।",
      },
    ],
    restart: "अपडेट के बाद Zotero को फिर से शुरू करने की सलाह दी जाती है।",
    confirm: "समझ गया",
    close: "अपडेट सूचना बंद करें",
  },
};
