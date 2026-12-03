// زر "تحميل الـ pdf" تحت كارت «أول 8 سكاشن - شرح تفاعلي» (سكر عملي)
// الكارت نفسه بيفضل يفتح السكاشن، والزر بس هو اللي بيفتح ملف الـ PDF على الدرايف
(function () {
    const PDF_URL = 'https://drive.google.com/file/d/1cc4p3G8Hywygz5d0zode-Wjmwz_Wvp2v/view?usp=drivesdk';
    const original = window.buildUnifiedSectionsCardHtml;
    if (typeof original !== 'function') return;
    window.openUnifiedSectionsPdf = function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        window.open(PDF_URL, '_blank');
        if (typeof playSuccessSound === 'function') playSuccessSound();
    };
    window.buildUnifiedSectionsCardHtml = function (group) {
        return '<div class="unified-card-with-pdf">' + original(group) +
            '<button type="button" onclick="openUnifiedSectionsPdf(event)" ' +
            'style="display:block;width:100%;box-sizing:border-box;margin:-4px 0 14px;padding:11px 14px;border-radius:14px;' +
            'border:1.5px solid var(--accent-gold, #f59e0b);background:rgba(245,158,11,0.12);color:var(--accent-gold, #f59e0b);' +
            'font-family:inherit;font-size:0.92rem;font-weight:800;cursor:pointer;">📥 تحميل الـ pdf</button></div>';
    };
})();
