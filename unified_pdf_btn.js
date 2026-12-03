// زر "تحميل الـ pdf" جوه كارت «أول 8 سكاشن - شرح تفاعلي» (سكر عملي)
// الزر تحت النص في ركن الكارت الشمال (جوه نفس الكارت). الضغط على الكارت بيفتح السكاشن، والزر بس هو اللي بيفتح الـ PDF على الدرايف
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
        const btn = '<div style="flex:0 0 100%;display:flex;justify-content:flex-start;direction:ltr;margin-top:10px;">' +
            '<button type="button" onclick="openUnifiedSectionsPdf(event)" ' +
            'style="direction:rtl;padding:9px 18px;border-radius:12px;' +
            'border:1.5px solid var(--accent-gold, #f59e0b);background:rgba(245,158,11,0.12);color:var(--accent-gold, #f59e0b);' +
            'font-family:inherit;font-size:0.85rem;font-weight:800;cursor:pointer;white-space:nowrap;">📥 تحميل الـ pdf</button></div>';
        html = html.replace('style="overflow: visible;"', 'style="overflow: visible; flex-wrap: wrap;"');
        const i = html.lastIndexOf('</div>');
        return i < 0 ? html : html.slice(0, i) + btn + html.slice(i);
    };
})();
