// زر "تحميل الـ pdf" جوه كارت «أول 8 سكاشن - شرح تفاعلي» (سكر عملي)
// الزر في ركن الكارت الشمال تحت (position:absolute) من غير ما يزود ارتفاع الكارت. الضغط على الكارت بيفتح السكاشن، والزر بس هو اللي بيفتح الـ PDF على الدرايف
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
        let html = original(group);
        const btn = '<button type="button" onclick="openUnifiedSectionsPdf(event)" ' +
            'style="position:absolute;left:10px;bottom:6px;direction:rtl;padding:4px 11px;border-radius:10px;' +
            'border:1.5px solid var(--accent-gold, #f59e0b);background:rgba(245,158,11,0.16);color:var(--accent-gold, #f59e0b);' +
            'font-family:inherit;font-size:0.74rem;font-weight:800;cursor:pointer;white-space:nowrap;z-index:2;">📥 تحميل الـ pdf</button>';
        html = html.replace('style="overflow: visible;"', 'style="overflow: visible; position: relative; padding-bottom: 38px;"');
        const i = html.lastIndexOf('</div>');
        return i < 0 ? html : html.slice(0, i) + btn + html.slice(i);
    };
})();
