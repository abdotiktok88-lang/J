// زر صغير "تحميل الـ pdf" جوه كارت «أول 8 سكاشن - شرح تفاعلي» (سكر عملي)
// الضغط على الكارت نفسه بيفتح السكاشن زي ما هو، والزر الصغير بس هو اللي بيفتح ملف الـ PDF على الدرايف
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
        const html = original(group);
        const btn = '<button type="button" onclick="openUnifiedSectionsPdf(event)" ' +
            'style="flex-shrink:0;align-self:center;margin-inline-start:8px;padding:6px 10px;border-radius:10px;' +
            'border:1.5px solid var(--accent-gold, #f59e0b);background:rgba(245,158,11,0.12);color:var(--accent-gold, #f59e0b);' +
            'font-family:inherit;font-size:0.72rem;font-weight:800;cursor:pointer;white-space:nowrap;">📥 تحميل الـ pdf</button>';
        const i = html.lastIndexOf('</div>');
        return i < 0 ? html : html.slice(0, i) + btn + html.slice(i);
    };
})();
