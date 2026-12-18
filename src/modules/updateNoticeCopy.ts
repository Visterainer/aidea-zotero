import type { PanelLang } from "./contextPanel/languages";

type NoticeItem = { label: string; text: string };
type UpdateNoticeCopy = {
  eyebrow: string;
  subject: string;
  lead: string;
  alsoLabel: string;
  items: [NoticeItem, NoticeItem, NoticeItem, NoticeItem];
  restart: string;
  confirm: string;
  close: string;
};

// The action names in quotes match the buttons in the queue and chat.
export const UPDATE_NOTICE_COPY: Record<PanelLang, UpdateNoticeCopy> = {
  "en-US": {
    eyebrow: "Update",
    subject: "Full-text translation and privacy",
    lead: "You can retry saving a translated PDF without starting over. You also choose whether the model sees document context when translating selected text.",
    alsoLabel: "This update includes",
    items: [
      {
        label: "Full-text translation",
        text: "Improved text recognition for scanned pages. If a translated PDF fails to save, click “Retry save” in the queue.",
      },
      {
        label: "Selection translation",
        text: "By default, only the selected text is sent. To share document context, enable it under Settings → Selection Translation.",
      },
      {
        label: "Model selection",
        text: "Models with the same name now use the provider you selected. In the Velvet Ribbon theme, the input box no longer covers the model list.",
      },
      {
        label: "Saving chats",
        text: "Click “Retry local save” below a reply to save the exchange without sending your question again.",
      },
    ],
    restart: "We recommend restarting Zotero after updating the AIdea plugin.",
    confirm: "Got it",
    close: "Close update notice",
  },
  "zh-CN": {
    eyebrow: "更新提示",
    subject: "全文翻译与隐私保护",
    lead: "译文保存失败时，无需重新翻译。划词翻译时，你可以决定是否让模型参考文档上下文。",
    alsoLabel: "本次更新",
    items: [
      {
        label: "全文翻译",
        text: "改进了扫描件的文字识别。译文已生成但保存失败时，可在任务队列中点击「补存」。",
      },
      {
        label: "划词翻译",
        text: "默认只发送选中的文字。如需提供文档上下文，可在「设置 → 划词翻译」中开启。",
      },
      {
        label: "模型选择",
        text: "同名模型会使用你选定的服务商。「丝绒缎带」皮肤下的模型列表不再被遮挡。",
      },
      {
        label: "对话保存",
        text: "点击回答下方的「仅重试保存」可重新保存本轮对话，无需再次发送问题。",
      },
    ],
    restart: "建议在 AIdea 插件更新后重启 Zotero。",
    confirm: "知道了",
    close: "关闭更新提示",
  },
  "zh-TW": {
    eyebrow: "更新提示",
    subject: "全文翻譯與隱私保護",
    lead: "儲存譯文失敗時，不必重新翻譯。使用劃詞翻譯時，你可以決定是否讓模型參考文件的上下文。",
    alsoLabel: "本次更新",
    items: [
      {
        label: "全文翻譯",
        text: "改善了掃描文件的文字辨識。若譯文已產生但儲存失敗，可在工作佇列中按一下「补存」。",
      },
      {
        label: "劃詞翻譯",
        text: "預設只會傳送選取的文字。如需提供文件上下文，可在「設定 → 劃詞翻譯」中開啟。",
      },
      {
        label: "模型選擇",
        text: "同名模型會使用你選定的服務供應商。「絲絨緞帶」外觀下的模型清單不再被遮住。",
      },
      {
        label: "儲存對話",
        text: "按一下回覆下方的「仅重试保存」即可重新儲存這輪對話，無需再次傳送問題。",
      },
    ],
    restart: "建議在 AIdea 外掛程式更新後重新啟動 Zotero。",
    confirm: "知道了",
    close: "關閉更新提示",
  },
  "ja-JP": {
    eyebrow: "更新のお知らせ",
    subject: "全文翻訳とプライバシー",
    lead: "訳文の保存に失敗しても、翻訳をやり直す必要はありません。選択範囲の翻訳では、文書の前後の文脈をモデルに送るかどうかを選べます。",
    alsoLabel: "今回の更新",
    items: [
      {
        label: "全文翻訳",
        text: "スキャンしたページの文字認識を改善しました。訳文の保存に失敗した場合は、キューの「Retry save」をクリックしてください。",
      },
      {
        label: "選択範囲の翻訳",
        text: "既定では選択したテキストのみを送信します。文脈を含めるには「設定 → 選択範囲の翻訳」で有効にしてください。",
      },
      {
        label: "モデルの選択",
        text: "同名のモデルでも選択したプロバイダーに接続します。「ベルベットリボン」テーマでモデル一覧が入力欄に隠れる問題も修正しました。",
      },
      {
        label: "会話の保存",
        text: "回答の下の「Retry local save」をクリックすると、質問を再送せずに保存をやり直せます。",
      },
    ],
    restart: "AIdea プラグインの更新後は、Zotero の再起動をおすすめします。",
    confirm: "了解",
    close: "更新のお知らせを閉じる",
  },
  "ko-KR": {
    eyebrow: "업데이트 안내",
    subject: "전체 번역 및 개인정보 보호",
    lead: "번역문 저장에 실패해도 다시 번역할 필요가 없습니다. 선택 영역을 번역할 때 문서의 맥락을 모델에 보낼지 선택할 수 있습니다.",
    alsoLabel: "이번 업데이트",
    items: [
      {
        label: "전체 번역",
        text: "스캔한 페이지의 문자 인식을 개선했습니다. 번역문이 생성되었지만 저장에 실패했다면 대기열에서 ‘Retry save’를 누르세요.",
      },
      {
        label: "선택 영역 번역",
        text: "기본적으로 선택한 텍스트만 전송합니다. 문서의 맥락도 보내려면 ‘설정 → 선택 영역 번역’에서 해당 옵션을 켜세요.",
      },
      {
        label: "모델 선택",
        text: "이름이 같은 모델도 선택한 제공업체에 연결됩니다. ‘벨벳 리본’ 테마에서 입력란이 모델 목록을 가리던 문제도 해결했습니다.",
      },
      {
        label: "대화 저장",
        text: "답변 아래의 ‘Retry local save’를 누르면 질문을 다시 보내지 않고 대화를 다시 저장할 수 있습니다.",
      },
    ],
    restart:
      "AIdea 플러그인을 업데이트한 후 Zotero를 다시 시작하는 것이 좋습니다.",
    confirm: "확인",
    close: "업데이트 안내 닫기",
  },
  "fr-FR": {
    eyebrow: "Mise à jour",
    subject: "Traduction intégrale et confidentialité",
    lead: "Si l’enregistrement échoue, vous pouvez le relancer sans retraduire le PDF. Pour les passages sélectionnés, vous décidez si le modèle reçoit le contexte du document.",
    alsoLabel: "Cette mise à jour comprend",
    items: [
      {
        label: "Traduction intégrale",
        text: "La reconnaissance des caractères des pages numérisées a été améliorée. Si le PDF traduit n’a pas pu être enregistré, cliquez sur « Retry save » dans la file d’attente.",
      },
      {
        label: "Traduction de la sélection",
        text: "Par défaut, seul le texte sélectionné est envoyé. Pour inclure le contexte du document, activez l’option dans Réglages → Traduction de la sélection.",
      },
      {
        label: "Choix du modèle",
        text: "Les modèles de même nom utilisent le fournisseur choisi. Avec le thème Ruban de velours, la zone de saisie ne masque plus la liste des modèles.",
      },
      {
        label: "Enregistrement des conversations",
        text: "Cliquez sur « Retry local save » sous la réponse pour réessayer l’enregistrement sans renvoyer votre question.",
      },
    ],
    restart:
      "Après la mise à jour de l’extension AIdea, nous vous conseillons de redémarrer Zotero.",
    confirm: "Compris",
    close: "Fermer l’avis de mise à jour",
  },
  "de-DE": {
    eyebrow: "Update",
    subject: "Volltextübersetzung und Datenschutz",
    lead: "Wenn das Speichern fehlschlägt, müssen Sie die PDF-Datei nicht erneut übersetzen. Bei markiertem Text entscheiden Sie, ob das Modell auch den Dokumentkontext erhält.",
    alsoLabel: "Dieses Update enthält",
    items: [
      {
        label: "Volltextübersetzung",
        text: "Die Texterkennung für gescannte Seiten wurde verbessert. Klicken Sie bei einem Speicherfehler in der Warteschlange auf „Retry save“.",
      },
      {
        label: "Markierten Text übersetzen",
        text: "Standardmäßig wird nur der markierte Text gesendet. Unter „Einstellungen → Markierungsübersetzung“ können Sie den Dokumentkontext hinzufügen.",
      },
      {
        label: "Modellauswahl",
        text: "Bei gleichnamigen Modellen wird der gewählte Anbieter verwendet. Im Design „Samtband“ verdeckt das Eingabefeld die Modellliste nicht mehr.",
      },
      {
        label: "Chats speichern",
        text: "Klicken Sie unter der Antwort auf „Retry local save“, um den Austausch erneut zu speichern, ohne die Frage noch einmal zu senden.",
      },
    ],
    restart:
      "Wir empfehlen, Zotero nach dem Update des AIdea-Plugins neu zu starten.",
    confirm: "Verstanden",
    close: "Update-Hinweis schließen",
  },
  "es-ES": {
    eyebrow: "Actualización",
    subject: "Traducción de texto completo y privacidad",
    lead: "Si falla el guardado, puedes volver a intentarlo sin traducir de nuevo el PDF. Al traducir una selección, tú decides si envías al modelo el contexto del documento.",
    alsoLabel: "Esta actualización incluye",
    items: [
      {
        label: "Traducción de texto completo",
        text: "Se ha mejorado el reconocimiento de texto en páginas escaneadas. Si no se guarda el PDF traducido, pulsa «Retry save» en la cola de tareas.",
      },
      {
        label: "Traducción de la selección",
        text: "Por defecto, solo se envía el texto seleccionado. Para incluir el contexto, activa la opción en Ajustes → Traducción de la selección.",
      },
      {
        label: "Selección de modelo",
        text: "Los modelos con el mismo nombre usan el proveedor elegido. En el tema Cinta de terciopelo, el campo de entrada ya no tapa la lista de modelos.",
      },
      {
        label: "Guardar conversaciones",
        text: "Pulsa «Retry local save» debajo de la respuesta para volver a guardar el intercambio sin reenviar la pregunta.",
      },
    ],
    restart:
      "Recomendamos reiniciar Zotero después de actualizar el complemento AIdea.",
    confirm: "Entendido",
    close: "Cerrar aviso de actualización",
  },
  "ru-RU": {
    eyebrow: "Обновление",
    subject: "Полный перевод и конфиденциальность",
    lead: "Если сохранить перевод не удалось, переводить PDF заново не нужно. При переводе выделенного текста вы решаете, отправлять ли модели контекст документа.",
    alsoLabel: "В этом обновлении",
    items: [
      {
        label: "Полный перевод",
        text: "Улучшено распознавание текста на сканированных страницах. Если переведённый PDF не сохранился, нажмите «Retry save» в очереди заданий.",
      },
      {
        label: "Перевод выделенного текста",
        text: "По умолчанию отправляется только выделенный текст. Чтобы включить контекст документа, откройте «Настройки → Перевод выделенного текста».",
      },
      {
        label: "Выбор модели",
        text: "Для моделей с одинаковыми именами используется выбранный поставщик. В теме «Бархатная лента» поле ввода больше не перекрывает список моделей.",
      },
      {
        label: "Сохранение чата",
        text: "Нажмите «Retry local save» под ответом, чтобы ещё раз сохранить вопрос и ответ без повторной отправки запроса.",
      },
    ],
    restart:
      "После обновления расширения AIdea рекомендуем перезапустить Zotero.",
    confirm: "Понятно",
    close: "Закрыть уведомление",
  },
  "pt-BR": {
    eyebrow: "Atualização",
    subject: "Tradução de texto completo e privacidade",
    lead: "Se o PDF traduzido não for salvo, você poderá tentar salvá-lo de novo sem refazer a tradução. Ao traduzir uma seleção, você escolhe se o modelo recebe o contexto do documento.",
    alsoLabel: "Esta atualização inclui",
    items: [
      {
        label: "Tradução de texto completo",
        text: "Melhoramos o reconhecimento de texto em páginas digitalizadas. Se o PDF traduzido não for salvo, clique em “Retry save” na fila de tarefas.",
      },
      {
        label: "Tradução da seleção",
        text: "Por padrão, apenas o texto selecionado é enviado. Para incluir o contexto do documento, ative a opção em Configurações → Tradução da seleção.",
      },
      {
        label: "Seleção de modelo",
        text: "Modelos com o mesmo nome usam o provedor escolhido. No tema Fita de Veludo, o campo de entrada não cobre mais a lista de modelos.",
      },
      {
        label: "Salvamento de conversas",
        text: "Clique em “Retry local save” abaixo da resposta para tentar salvar a conversa novamente sem reenviar a pergunta.",
      },
    ],
    restart: "Recomendamos reiniciar o Zotero após atualizar o plugin AIdea.",
    confirm: "Entendi",
    close: "Fechar aviso de atualização",
  },
  "fa-IR": {
    eyebrow: "به‌روزرسانی",
    subject: "ترجمهٔ متن کامل و حریم خصوصی",
    lead: "اگر ذخیرهٔ ترجمه ناموفق بود، نیازی به ترجمهٔ دوبارهٔ PDF نیست. هنگام ترجمهٔ متن انتخابی می‌توانید تعیین کنید که آیا متن پیرامون آن نیز به مدل فرستاده شود یا خیر.",
    alsoLabel: "در این نسخه",
    items: [
      {
        label: "ترجمهٔ متن کامل",
        text: "تشخیص متن در صفحه‌های اسکن‌شده بهبود یافته است. اگر PDF ترجمه‌شده ذخیره نشد، در صف کارها روی «Retry save» کلیک کنید.",
      },
      {
        label: "ترجمهٔ متن انتخابی",
        text: "به‌طور پیش‌فرض فقط متن انتخابی فرستاده می‌شود. برای افزودن متن پیرامون آن، گزینهٔ مربوط را در بخش «ترجمهٔ متن انتخابی» در تنظیمات فعال کنید.",
      },
      {
        label: "انتخاب مدل",
        text: "مدل‌های هم‌نام از ارائه‌دهندهٔ انتخابی شما استفاده می‌کنند. در پوستهٔ «روبان مخملی» هم کادر ورودی دیگر فهرست مدل‌ها را نمی‌پوشاند.",
      },
      {
        label: "ذخیرهٔ گفتگو",
        text: "برای تلاش دوباره برای ذخیرهٔ پرسش و پاسخ بدون ارسال مجدد پرسش، زیر پاسخ روی «Retry local save» کلیک کنید.",
      },
    ],
    restart:
      "پیشنهاد می‌کنیم پس از به‌روزرسانی افزونهٔ AIdea، Zotero را دوباره راه‌اندازی کنید.",
    confirm: "متوجه شدم",
    close: "بستن پیام به‌روزرسانی",
  },
  "ar-SA": {
    eyebrow: "تحديث",
    subject: "ترجمة النص الكامل والخصوصية",
    lead: "إذا تعذّر حفظ الترجمة، فلن تحتاج إلى ترجمة ملف PDF من جديد. وعند ترجمة نص محدد، يمكنك اختيار ما إذا كنت تريد إرسال سياق المستند إلى النموذج.",
    alsoLabel: "يتضمن هذا التحديث",
    items: [
      {
        label: "ترجمة النص الكامل",
        text: "تحسّن التعرّف على النص في الصفحات الممسوحة ضوئيًا. إذا تعذّر حفظ ملف PDF المترجم، فانقر على «Retry save» في قائمة المهام.",
      },
      {
        label: "ترجمة التحديد",
        text: "يُرسَل النص المحدد وحده تلقائيًا. لإرفاق سياق المستند، فعّل الخيار ضمن «ترجمة التحديد» في الإعدادات.",
      },
      {
        label: "اختيار النموذج",
        text: "تستخدم النماذج المتطابقة في الاسم مزوّد الخدمة الذي اخترته. ولم يعد حقل الإدخال يحجب قائمة النماذج في سمة «الشريط المخملي».",
      },
      {
        label: "حفظ المحادثة",
        text: "انقر على «Retry local save» أسفل الرد لمحاولة حفظ السؤال والرد من جديد دون إعادة إرسال السؤال.",
      },
    ],
    restart: "نوصي بإعادة تشغيل Zotero بعد تحديث إضافة AIdea.",
    confirm: "فهمت",
    close: "إغلاق إشعار التحديث",
  },
  "hi-IN": {
    eyebrow: "अपडेट",
    subject: "पूरे दस्तावेज़ का अनुवाद और गोपनीयता",
    lead: "अगर अनुवाद सेव नहीं हुआ तो PDF का फिर से अनुवाद करने की ज़रूरत नहीं है। चुने हुए अंश का अनुवाद करते समय आप तय कर सकते हैं कि दस्तावेज़ का संदर्भ मॉडल को भेजना है या नहीं।",
    alsoLabel: "इस अपडेट में",
    items: [
      {
        label: "पूरे दस्तावेज़ का अनुवाद",
        text: "स्कैन किए गए पन्नों पर टेक्स्ट की पहचान बेहतर हुई है। अगर अनुवादित PDF सेव नहीं हुआ, तो कार्य सूची में “Retry save” पर क्लिक करें।",
      },
      {
        label: "चुने हुए अंश का अनुवाद",
        text: "डिफ़ॉल्ट रूप से सिर्फ़ चुना हुआ टेक्स्ट भेजा जाता है। दस्तावेज़ का संदर्भ भेजने के लिए सेटिंग में “चयन अनुवाद” का विकल्प चालू करें।",
      },
      {
        label: "मॉडल का चयन",
        text: "एक ही नाम के मॉडल अब आपके चुने हुए सेवा प्रदाता का इस्तेमाल करते हैं। “वेलवेट रिबन” थीम में इनपुट बॉक्स अब मॉडल की सूची नहीं ढकता।",
      },
      {
        label: "चैट सेव करना",
        text: "सवाल दोबारा भेजे बिना इस सवाल और जवाब को फिर से सेव करने के लिए जवाब के नीचे “Retry local save” पर क्लिक करें।",
      },
    ],
    restart:
      "AIdea प्लगइन को अपडेट करने के बाद हमारा सुझाव है कि आप Zotero को फिर से शुरू करें।",
    confirm: "समझ गया",
    close: "अपडेट सूचना बंद करें",
  },
};
