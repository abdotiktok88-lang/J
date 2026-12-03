// جدول امتحانات العملي والشفوي (ديسمبر 2026) - مكتوب يدويًا في الكود
(function () {
    const EXAMS = [
        { date: '2026-12-06', day: 'الأحد', icon: '🧀', name: 'تكنولوجيا الجبن والألبان المتخمرة', practical: 'الساعة 12', oral: 'الشفوي الساعة 8 مع د/ نهى', end: '2026-12-06T15:00:00+02:00' },
        { date: '2026-12-07', day: 'الاثنين', icon: '🥛', name: 'كيمياء الألبان', practical: 'الساعة 10', oral: 'الشفوي بعد امتحان العملي مع د/ عطية الله', end: '2026-12-07T13:00:00+02:00' },
        { date: '2026-12-09', day: 'الأربعاء', icon: '🍬', name: 'تكنولوجيا السكر والحلوى', practical: 'الساعة 10:30', oral: 'الشفوي هيكون أسئلته في نفس ورقة امتحان العملي', end: '2026-12-09T13:30:00+02:00' },
        { date: '2026-12-12', day: 'السبت', icon: '🥩', name: 'تكنولوجيا اللحوم', practical: 'الساعة 10', oral: 'الشفوي هيكون أسئلته في نفس ورقة امتحان العملي', end: '2026-12-12T13:00:00+02:00' },
        { date: '2026-12-14', day: 'الاثنين', icon: '🏢', name: 'الإدارة الفنية لمصانع الألبان', practical: 'الساعة 12', oral: 'الشفوي الساعة 9 مع د/ عبدالعال', end: '2026-12-14T15:00:00+02:00' },
        { date: '2026-12-15', day: 'الثلاثاء', icon: '🌾', name: 'تكنولوجيا الحبوب ومنتجاتها', practical: 'الساعة 10', oral: 'الشفوي هيكون في نفس ورقة امتحان العملي', end: '2026-12-15T13:00:00+02:00' }
    ];
    const NOTE = 'جميع الشفوي من محتوى العملي';

    function cairoToday() {
        const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
        return p; // YYYY-MM-DD
    }
    function dayDiff(a, b) {
        return Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000);
    }
    function status(e) {
        if (Date.now() > Date.parse(e.end)) return { t: 'خلص ✅', past: true };
        const d = dayDiff(e.date, cairoToday());
        if (d <= 0) return { t: 'النهاردة 🔥', past: false };
        if (d === 1) return { t: 'بكرة', past: false };
        if (d === 2) return { t: 'بعد بكرة', past: false };
        return { t: 'باقي ' + d + ' أيام', past: false };
    }
    function dm(e) { const p = e.date.split('-'); return parseInt(p[2], 10) + '/' + parseInt(p[1], 10); }
    function nextIndex() {
        for (let i = 0; i < EXAMS.length; i++) if (!status(EXAMS[i]).past) return i;
        return -1;
    }

    function renderExamsTab() {
        const box = document.getElementById('acad-exams-list');
        if (!box) return;
        const nx = nextIndex();
        let h = '<div style="font-size:0.78rem;opacity:0.8;text-align:center;margin-bottom:10px;">📌 ' + NOTE + '</div>';
        EXAMS.forEach((e, i) => {
            const s = status(e);
            const hl = i === nx ? 'border:1.5px solid #f59e0b;' : '';
            h += '<div class="acad-glass-card" style="margin-bottom:10px;padding:14px 16px;' + hl + (s.past ? 'opacity:0.5;' : '') + '">' +
                '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">' +
                '<div style="font-weight:800;">' + e.icon + ' ' + e.day + ' ' + dm(e) + '</div>' +
                '<div style="font-size:0.75rem;font-weight:800;padding:3px 10px;border-radius:20px;background:rgba(245,158,11,0.15);color:#f59e0b;">' + status(e).t + '</div></div>' +
                '<div style="font-size:1rem;font-weight:800;margin-bottom:6px;">' + e.name + '</div>' +
                '<div style="font-size:0.85rem;line-height:1.7;">📝 العملي: ' + e.practical + '<br>🗣️ ' + e.oral + '</div></div>';
        });
        box.innerHTML = h;
    }

    function renderHomeWidget() {
        let w = document.getElementById('home-exams-widget');
        if (!w) {
            const evt = document.querySelector('.eng-bento-card[onclick="openEventsHub()"]');
            if (!evt || !evt.parentNode) return;
            w = document.createElement('div');
            w.id = 'home-exams-widget';
            w.className = 'acad-glass-card';
            w.style.cssText = 'grid-column:1/-1;margin-top:10px;padding:8px 12px 10px;';
            evt.parentNode.insertBefore(w, evt.nextSibling);
        }
        const nx = nextIndex();
        let items = '';
        EXAMS.forEach((e) => {
            const s = status(e);
            items += '<div style="height:58px;scroll-snap-align:start;display:flex;flex-direction:column;justify-content:center;box-sizing:border-box;' + (s.past ? 'opacity:0.45;' : '') + '">' +
                '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">' +
                '<div style="font-weight:800;font-size:0.88rem;">' + e.icon + ' ' + e.name + '</div>' +
                '<div style="font-size:0.7rem;font-weight:800;color:#f59e0b;white-space:nowrap;">' + s.t + '</div></div>' +
                '<div style="font-size:0.75rem;opacity:0.85;margin-top:2px;">' + e.day + ' ' + dm(e) + ' • العملي ' + e.practical.replace('الساعة ', '') + '</div></div>';
        });
        w.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:2px;">' +
            '<div style="font-weight:800;font-size:0.8rem;color:#f59e0b;">📝 امتحانات العملي</div>' +
            '<div style="font-size:0.7rem;opacity:0.7;" onclick="openExamScheduleTab()">الكل ›</div></div>' +
            '<div id="home-exams-scroll" style="height:58px;overflow-y:auto;scroll-snap-type:y mandatory;scrollbar-width:none;-webkit-overflow-scrolling:touch;">' + items + '</div>' +
            '<div style="text-align:center;font-size:0.65rem;opacity:0.5;">↕ اسحب لفوق وتحت</div>';
        const sc = document.getElementById('home-exams-scroll');
        if (sc && nx > 0) sc.scrollTop = nx * 58;
    }

    window.openExamScheduleTab = function () {
        try { openAcademicHub(); switchAcademicTab('exams'); } catch (err) { console.error(err); }
    };

    function init() { renderExamsTab(); renderHomeWidget(); }
    init();
    setInterval(function () { renderExamsTab(); }, 600000);
})();
