import type { PanelLang } from "./contextPanel/languages";

type ChristmasNoticeCopy = {
  greeting: string;
  label: string;
  hint: string;
  restart: string;
  confirm: string;
  close: string;
};

export const CHRISTMAS_NOTICE_COPY: Record<PanelLang, ChristmasNoticeCopy> = {
  "en-US": {
    greeting: "Merry Christmas",
    label: "Enable the Velvet Ribbon Christmas theme",
    hint: "Applies when you confirm. You can change it later in Settings.",
    restart: "We recommend restarting Zotero after updating the AIdea plugin.",
    confirm: "Got it",
    close: "Close",
  },
  "zh-CN": {
    greeting: "圣诞快乐",
    label: "启用「丝绒缎带」圣诞皮肤",
    hint: "确认后生效，之后可在设置中更换。",
    restart: "建议在 AIdea 插件更新后重启 Zotero。",
    confirm: "知道了",
    close: "关闭",
  },
  "zh-TW": {
    greeting: "聖誕快樂",
    label: "啟用「絲絨緞帶」聖誕外觀",
    hint: "確認後生效，之後可在設定中更換。",
    restart: "建議在 AIdea 外掛程式更新後重新啟動 Zotero。",
    confirm: "知道了",
    close: "關閉",
  },
  "ja-JP": {
    greeting: "メリークリスマス",
    label: "クリスマステーマ「ベルベットリボン」を使う",
    hint: "確認すると適用されます。後から設定で変更できます。",
    restart: "AIdea プラグインの更新後は、Zotero の再起動をおすすめします。",
    confirm: "OK",
    close: "閉じる",
  },
  "ko-KR": {
    greeting: "메리 크리스마스",
    label: "‘벨벳 리본’ 크리스마스 테마 사용",
    hint: "확인하면 적용되며 나중에 설정에서 변경할 수 있습니다.",
    restart:
      "AIdea 플러그인을 업데이트한 후 Zotero를 다시 시작하는 것이 좋습니다.",
    confirm: "확인",
    close: "닫기",
  },
  "fr-FR": {
    greeting: "Joyeux Noël",
    label: "Activer le thème de Noël « Ruban de velours »",
    hint: "Le thème s’applique à la confirmation. Vous pouvez le changer dans les paramètres.",
    restart:
      "Après la mise à jour de l’extension AIdea, nous vous conseillons de redémarrer Zotero.",
    confirm: "Compris",
    close: "Fermer",
  },
  "de-DE": {
    greeting: "Frohe Weihnachten",
    label: "Weihnachtsthema „Samtband“ aktivieren",
    hint: "Wird beim Bestätigen übernommen. Später in den Einstellungen änderbar.",
    restart:
      "Wir empfehlen, Zotero nach dem Update des AIdea-Plugins neu zu starten.",
    confirm: "Verstanden",
    close: "Schließen",
  },
  "es-ES": {
    greeting: "Feliz Navidad",
    label: "Activar el tema navideño «Cinta de terciopelo»",
    hint: "Se aplicará al confirmar. Puedes cambiarlo después en los ajustes.",
    restart:
      "Recomendamos reiniciar Zotero después de actualizar el complemento AIdea.",
    confirm: "Entendido",
    close: "Cerrar",
  },
  "ru-RU": {
    greeting: "С Рождеством!",
    label: "Включить рождественскую тему «Бархатная лента»",
    hint: "Тема применится после подтверждения. Позже её можно сменить в настройках.",
    restart:
      "После обновления расширения AIdea рекомендуем перезапустить Zotero.",
    confirm: "Понятно",
    close: "Закрыть",
  },
  "pt-BR": {
    greeting: "Feliz Natal",
    label: "Ativar o tema de Natal «Fita de Veludo»",
    hint: "O tema será aplicado ao confirmar. Depois, você pode alterá-lo nas configurações.",
    restart: "Recomendamos reiniciar o Zotero após atualizar o plugin AIdea.",
    confirm: "Entendi",
    close: "Fechar",
  },
  "ar-SA": {
    greeting: "عيد ميلاد مجيد",
    label: "تفعيل سمة عيد الميلاد «الشريط المخملي»",
    hint: "تُطبّق السمة عند التأكيد. يمكنك تغييرها لاحقًا من الإعدادات.",
    restart: "نوصي بإعادة تشغيل Zotero بعد تحديث إضافة AIdea.",
    confirm: "حسنًا",
    close: "إغلاق",
  },
  "fa-IR": {
    greeting: "کریسمس مبارک",
    label: "فعال کردن پوستهٔ کریسمس «روبان مخملی»",
    hint: "پس از تأیید اعمال می‌شود. بعداً می‌توانید آن را در تنظیمات تغییر دهید.",
    restart:
      "پیشنهاد می‌کنیم پس از به‌روزرسانی افزونهٔ AIdea، Zotero را دوباره راه‌اندازی کنید.",
    confirm: "متوجه شدم",
    close: "بستن",
  },
  "hi-IN": {
    greeting: "क्रिसमस की शुभकामनाएँ",
    label: "क्रिसमस की «वेलवेट रिबन» थीम चालू करें",
    hint: "पुष्टि करते ही थीम लागू होगी। बाद में इसे सेटिंग में बदल सकते हैं।",
    restart:
      "AIdea प्लगइन को अपडेट करने के बाद हमारा सुझाव है कि आप Zotero को फिर से शुरू करें।",
    confirm: "ठीक है",
    close: "बंद करें",
  },
};
