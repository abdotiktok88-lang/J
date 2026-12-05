/* ============================================================
   stars.js — نظام نجوم المذاكرة ⭐ (لوحة أوائل تراكمية)
   ------------------------------------------------------------------
   الفكرة:
   - كل إجابة صح في تحدي يومي = نجمة، + بونص 3 لو الدرجة كاملة.
   - النجوم بتتحسب بس لو الطالب حل خلال مدة التحدي (ساعة السيرفر).
   - كل تحدٍ يدّي نجومه مرة واحدة فقط (مفتاحه معرّف التحدي).
   - التحديات المنشورة قبل التفعيل ما بتدّيش نجوم (من غير backfill).
   - النظام ما بيلمسش XP ولا العملات ولا ترتيب التحدي نفسه.
   - اللوحة التراكمية تاب لوحده في شاشة التحدي (جنب التحديات السابقة)، وكارت فوق في
     شاشة التحديات ولوحة المتصدرين. التاب بيتضاف من الملف ده نفسه، فشاشة التحدي
     وأوائلها ما اتلمسوش خالص (صفر تغيير في index.html أو daily_challenge.js).
   ============================================================ */
(function () {
    'use strict';

    var DEFAULTS = {
        perCorrect: 1,      // نجمة لكل إجابة صح
        fullBonus: 3,       // بونص الدرجة الكاملة
        graceMs: 60000,     // هامش بعد نهاية التحدي لقبول محاولة بدأت في الوقت
        boardSize: 20,      // عدد المستخدمين اللي بنقرأهم للترتيب
        topList: 10         // عدد المعروض في الليستة
    };

    var S = {
        phone: null,
        cfg: null,          // إعدادات من settings/stars_config
        idx: {},            // daily_challenges_index
        parts: {},          // id -> بيانات مشاركتي
        rows: [],           // ترتيب المستخدمين
        boardErr: null,
        indexRef: null,
        boardRef: null,
        partRefs: {},
        tick: null,
        bootTimer: null,
        slots: {}
    };

    // ---------- أدوات مساعدة ----------
    function dbx() {
        try { if (typeof db !== 'undefined' && db) return db; } catch (e) {}
        try { return firebase.database(); } catch (e) { return null; }
    }
    function nowMs() {
        try { if (typeof getRealTimeMs === 'function') return getRealTimeMs(); } catch (e) {}
        return Date.now();
    }
    function me() {
        try {
            if (typeof currentUser !== 'undefined' && currentUser && currentUser.phone) return currentUser;
        } catch (e) {}
        return null;
    }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    function toast(msg, type) {
        try { if (typeof showTopToast === 'function') showTopToast(msg, type || 'success'); } catch (e) {}
    }
    function pathOf(id) {
        return id === 'legacy' ? 'daily_challenge' : 'daily_challenges/' + id;
    }

    // ---------- حساب النجوم ----------
    function calcStars(score, total) {
        var per = num(S.cfg && S.cfg.perCorrect) || DEFAULTS.perCorrect;
        var bonus = (S.cfg && S.cfg.fullBonus != null) ? num(S.cfg.fullBonus) : DEFAULTS.fullBonus;
        var s = num(score) * per;
        if (num(total) > 0 && num(score) >= num(total)) s += bonus;
        return s;
    }
    function isFinished(p, total) {
        if (!p) return false;
        if (p.finished === true) return true;
        return p.finished === undefined && num(p.answeredCount) >= num(total) && num(total) > 0;
    }
    // هل المحاولة اتحلت جوه مدة التحدي (بساعة السيرفر)؟
    function insideWindow(meta, finishedAt) {
        var fin = num(finishedAt);
        if (!fin) return false;
        var startMs = Date.parse(meta && meta.startTimeIso ? meta.startTimeIso : '');
        var endMs = num(meta && meta.endAtMs);
        if (!isFinite(startMs) || !endMs) return false;
        return fin >= startMs && fin <= endMs + DEFAULTS.graceMs;
    }
    function isActivated(meta) {
        if (!S.cfg || !num(S.cfg.activatedAt)) return false;
        var created = num(meta && meta.createdAt);
        var startMs = Date.parse(meta && meta.startTimeIso ? meta.startTimeIso : '');
        var ref = created || (isFinite(startMs) ? startMs : 0);
        return ref >= num(S.cfg.activatedAt);
    }

    // ---------- منح النجوم (مرة واحدة لكل تحدٍ) ----------
    function evaluate(id, meta, p) {
        if (!id || !meta || !p || !S.phone) return;
        var total = num(meta.qCount);
        if (!isFinished(p, total)) return;
        if (!isActivated(meta)) return;
        if (!insideWindow(meta, p.finishedAt)) return;
        var stars = calcStars(p.score, total);
        if (stars <= 0) return;
        grant(id, stars, num(p.score), total, num(p.finishedAt));
    }

    function grant(id, stars, score, total, finishedAt) {
        var db = dbx();
        if (!db || !S.phone) return;
        var phone = S.phone;
        db.ref('users/' + phone).transaction(function (u) {
            if (!u) return u;
            if (u.stars_awards && u.stars_awards[id]) return;   // اتمنحت قبل كده
            var awards = u.stars_awards || {};
            awards[id] = { stars: stars, score: score, total: total, at: finishedAt };
            u.stars_awards = awards;
            u.quiz_stars = num(u.quiz_stars) + stars;
            u.stars_last = finishedAt;
            return u;
        }).then(function (res) {
            if (!res || !res.committed) return;
            var u = res.snapshot.val() || {};
            var cu = me();
            if (cu) { cu.quiz_stars = num(u.quiz_stars); cu.stars_last = u.stars_last; }
            var extra = (total > 0 && score >= total) ? ' (منهم +' + (num(S.cfg && S.cfg.fullBonus) || DEFAULTS.fullBonus) + ' بونص الدرجة الكاملة)' : '';
            toast('+' + stars + ' نجمة مذاكرة جديدة' + extra, 'success');
        }).catch(function () {});
    }

    // ---------- المزامنة مع فايربيز ----------
    function bindIndex(db) {
        if (S.indexRef) return;
        S.indexRef = db.ref('daily_challenges_index');
        S.indexRef.on('value', function (snap) {
            S.idx = snap.val() || {};
            syncParticipants();
            render();
        }, function () {});
    }

    function syncParticipants() {
        var db = dbx();
        if (!db || !S.phone) return;
        var wanted = {};
        Object.keys(S.idx || {}).forEach(function (id) {
            var meta = S.idx[id];
            if (!meta) return;
            if (!isActivated(meta)) return;
            wanted[id] = true;
            if (S.partRefs[id]) return;
            var ref = db.ref(pathOf(id) + '/participants/' + S.phone);
            var fn = function (snap) {
                S.parts[id] = snap.val() || null;
                evaluate(id, S.idx[id], S.parts[id]);
                render();
            };
            ref.on('value', fn, function () {});
            S.partRefs[id] = { ref: ref, fn: fn };
        });
        // إزالة المستمعين للتحديات اللي خرجت من الفهرس
        Object.keys(S.partRefs).forEach(function (id) {
            if (wanted[id]) return;
            try { S.partRefs[id].ref.off('value', S.partRefs[id].fn); } catch (e) {}
            delete S.partRefs[id];
            delete S.parts[id];
        });
    }

    function bindBoard(db) {
        if (S.boardRef) return;
        S.boardRef = db.ref('users').orderByChild('quiz_stars').limitToLast(DEFAULTS.boardSize);
        S.boardRef.on('value', function (snap) {
            var rows = [];
            snap.forEach(function (c) {
                var u = c.val() || {};
                var stars = num(u.quiz_stars);
                if (stars <= 0) return;
                rows.push({
                    phone: c.key,
                    name: u.name || 'طالب',
                    avatar: u.avatar || '',
                    stars: stars,
                    last: num(u.stars_last)
                });
            });
            rows.sort(function (a, b) {
                if (b.stars !== a.stars) return b.stars - a.stars;
                if (a.last !== b.last) return (a.last || 0) - (b.last || 0); // الأسبق في الوصول
                return String(a.name).localeCompare(String(b.name), 'ar');
            });
            S.rows = rows;
            S.boardErr = null;
            render();
        }, function (err) {
            S.boardErr = (err && (err.code || err.message)) || 'error';
            render();
        });
    }

    function bindConfig(db) {
        db.ref('settings/stars_config').on('value', function (snap) {
            S.cfg = snap.val() || null;
            syncParticipants();
            render();
        }, function () {});
    }

    function start(phone) {
        var db = dbx();
        if (!db) return;
        if (S.phone === phone) return;
        stopListeners();
        S.phone = phone;
        S.parts = {};
        S.rows = [];
        S.boardErr = null;
        bindConfig(db);
        bindIndex(db);
        bindBoard(db);
    }

    function stopListeners() {
        Object.keys(S.partRefs).forEach(function (id) {
            try { S.partRefs[id].ref.off('value', S.partRefs[id].fn); } catch (e) {}
        });
        S.partRefs = {};
        try { if (S.indexRef) S.indexRef.off(); } catch (e) {}
        try { if (S.boardRef) S.boardRef.off(); } catch (e) {}
        S.indexRef = null;
        S.boardRef = null;
    }

    // ---------- نافذة الوقت ----------
    function windowInfo() {
        var t = nowMs();
        var open = [];
        Object.keys(S.idx || {}).forEach(function (id) {
            var m = S.idx[id];
            if (!m) return;
            var startMs = Date.parse(m.startTimeIso || '');
            var endMs = num(m.endAtMs);
            if (!isFinite(startMs) || !endMs) return;
            if (t >= startMs && t < endMs) open.push({ id: id, endMs: endMs });
        });
        open.sort(function (a, b) { return b.endMs - a.endMs; });
        return open.length ? { open: true, endMs: open[0].endMs, leftMs: open[0].endMs - t } : { open: false };
    }

    function fmtLeft(ms) {
        if (ms <= 0) return 'خلص';
        var m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000);
        if (m >= 60) {
            var h = Math.floor(m / 60);
            return h + ' ساعة و ' + (m % 60) + ' دقيقة';
        }
        return m + ':' + String(s).padStart(2, '0');
    }

    // ---------- الواجهة ----------
    // ستايل صغير لشريط التابات عشان التلات تابات يفضلوا في سطر واحد على الموبايل
    function ensureStyle() {
        if (document.getElementById('stars-tabs-style')) return;
        var st = document.createElement('style');
        st.id = 'stars-tabs-style';
        st.textContent = '#view-daily-challenge .cl-tabs .cl-tab-btn{font-size:0.7rem;padding:9px 3px;white-space:nowrap;}';
        (document.head || document.documentElement).appendChild(st);
    }

    // تاب ثالث في شريط تابات شاشة التحدي: ⭐ أوائل الستارز
    function ensureTab() {
        ensureStyle();
        var bar = document.querySelector('#view-daily-challenge .cl-tabs');
        if (!bar) return null;
        var btn = document.getElementById('dc-tab-stars-btn');
        if (!btn) {
            btn = document.createElement('button');
            btn.id = 'dc-tab-stars-btn';
            btn.className = 'cl-tab-btn';
            btn.innerHTML = '⭐ أوائل الستارز';
            btn.onclick = function () {
                if (typeof window.switchDCTab === 'function') window.switchDCTab('stars', btn);
                else openStarsTab(btn);
            };
            bar.appendChild(btn);
        }
        var panel = document.getElementById('dc-tab-stars');
        if (!panel) {
            var view = document.getElementById('view-daily-challenge');
            if (!view) return null;
            panel = document.createElement('div');
            panel.id = 'dc-tab-stars';
            panel.style.display = 'none';
            view.appendChild(panel);
        }
        return panel;
    }

    function openStarsTab(btn) {
        var btns = document.querySelectorAll('#view-daily-challenge .cl-tab-btn');
        for (var i = 0; i < btns.length; i++) btns[i].classList.remove('active');
        if (btn) btn.classList.add('active');
        var live = document.getElementById('dc-tab-live');
        var arch = document.getElementById('dc-tab-archive');
        if (live) live.style.display = 'none';
        if (arch) arch.style.display = 'none';
        var panel = ensureTab();
        if (panel) panel.style.display = 'block';
        render();
    }

    // بنلف دالة التطبيق عشان نعرف نظهر/نخفي التاب من غير ما نلمس daily_challenge.js
    function hookSwitchDCTab() {
        var orig = window.switchDCTab;
        if (typeof orig !== 'function' || orig.__starsHooked) return;
        var wrapped = function (tabName, btnEl) {
            var r = orig.apply(this, arguments);
            var panel = document.getElementById('dc-tab-stars');
            if (panel) panel.style.display = (tabName === 'stars') ? 'block' : 'none';
            if (tabName === 'stars') { try { render(); } catch (e) {} }
            return r;
        };
        wrapped.__starsHooked = true;
        window.switchDCTab = wrapped;
    }

    // لو التطبيق فتح تاب تاني مباشرة (من غير switchDCTab) نخفي تاب الستارز
    function enforceTab() {
        var panel = document.getElementById('dc-tab-stars');
        if (!panel || panel.style.display === 'none') return;
        var btn = document.getElementById('dc-tab-stars-btn');
        if (btn && btn.classList.contains('active')) return;
        panel.style.display = 'none';
    }

    function ensureSlot(where) {
        var host, slot;
        if (where === 'hub') {
            host = document.getElementById('view-challenges-hub');
            slot = document.getElementById('stars-board-slot-hub');
            if (!host) return null;
            if (!slot || slot.parentElement !== host) {
                slot = document.createElement('div');
                slot.id = 'stars-board-slot-hub';
                host.insertBefore(slot, host.firstChild);
            }
            return slot;
        }
        if (where === 'lb') {
            host = document.getElementById('view-leaderboard');
            slot = document.getElementById('stars-board-slot-lb');
            if (!host) return null;
            if (!slot || slot.parentElement !== host) {
                slot = document.createElement('div');
                slot.id = 'stars-board-slot-lb';
                host.insertBefore(slot, host.firstChild);
            }
            return slot;
        }
        // تاب أوائل الستارز التراكمي في شاشة التحدي (تاب ثالث جنب التحديات السابقة)
        host = document.getElementById('dc-tab-stars');
        if (!host) return null;
        slot = document.getElementById('stars-board-slot-tab');
        if (!slot || slot.parentElement !== host) {
            slot = document.createElement('div');
            slot.id = 'stars-board-slot-tab';
            host.appendChild(slot);
        }
        return slot;
    }

    function myStars() {
        var cu = me();
        if (cu && cu.quiz_stars != null) return num(cu.quiz_stars);
        for (var i = 0; i < S.rows.length; i++) {
            if (S.rows[i].phone === S.phone) return S.rows[i].stars;
        }
        return 0;
    }

    function myRank() {
        for (var i = 0; i < S.rows.length; i++) if (S.rows[i].phone === S.phone) return i + 1;
        return 0;
    }

    function windowNoteHtml() {
        var w = windowInfo();
        if (!S.cfg || !num(S.cfg.activatedAt)) return '<span style="color:#f59e0b;">⭐ النظام بيتفعّل مع أول تحدٍ جديد</span>';
        if (w.open) return '<span style="color:var(--accent-emerald);">⏳ النجوم بتتحسب لحد ما التحدي يخلص: <b id="stars-countdown">' + esc(fmtLeft(w.leftMs)) + '</b></span>';
        return '<span style="color:var(--text-sub);">النجوم بتتحسب وقت التحدي بس</span>';
    }

    function cardHtml(compact) {
        var rows = S.rows;
        var top = rows.slice(0, DEFAULTS.topList);
        var my = myStars();
        var rank = myRank();
        var h = '';
        h += '<div class="auth-card" style="padding:14px; margin-bottom:16px; border-color: rgba(212,175,55,0.45); background: linear-gradient(135deg, rgba(212,175,55,0.12), rgba(212,175,55,0.02));">';
        h += '<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:10px; flex-wrap:wrap;">';
        h += '<div style="font-weight:900; font-size:1rem; color:var(--accent-gold);">⭐ أوائل الستارز (تراكمي)</div>';
        h += '<div id="stars-window-note" style="font-size:0.68rem; font-weight:800;">' + windowNoteHtml() + '</div>';
        h += '</div>';

        if (S.boardErr) {
            h += '<div style="font-size:0.75rem; color:#f59e0b; font-weight:800; padding:6px 0;">الترتيب لسه بيتجهّز، جرّب تحديث الصفحة بعد شوية.</div>';
        } else if (!top.length) {
            h += '<div style="font-size:0.78rem; color:var(--text-sub); font-weight:700; padding:8px 0; text-align:center;">لسه محدش جمع نجوم. كن أول واحد ⭐</div>';
        } else {
            // منصة أول 3
            h += '<div style="display:flex; align-items:flex-end; justify-content:center; gap:8px; margin:6px 0 10px;">';
            var order = [1, 0, 2];
            var medals = ['2', '1', '3'];
            var heights = ['46px', '62px', '38px'];
            for (var k = 0; k < 3; k++) {
                var idx = order[k];
                var u = top[idx];
                if (!u) { h += '<div style="flex:1; max-width:110px;"></div>'; continue; }
                var isMe = u.phone === S.phone;
                h += '<div style="flex:1; max-width:110px; text-align:center;">';
                h += '<div style="font-size:0.72rem; font-weight:900; color:' + (isMe ? 'var(--accent-emerald)' : 'var(--text-main)') + '; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + esc(String(u.name).split(' ')[0]) + '</div>';
                h += '<div style="font-size:0.8rem; font-weight:900; color:var(--accent-gold);">' + u.stars + ' ★</div>';
                h += '<div style="height:' + heights[k] + '; margin-top:4px; border-radius:10px 10px 0 0; background: rgba(212,175,55,' + (idx === 0 ? '0.35' : '0.18') + '); border:1px solid rgba(212,175,55,0.4); display:flex; align-items:flex-start; justify-content:center; padding-top:2px; font-size:1rem; font-weight:900; color:#0b0f14;">' + medals[k] + '</div>';
                h += '</div>';
            }
            h += '</div>';

            if (!compact) {
                h += '<div class="leaderboard-list">';
                for (var i = 3; i < top.length; i++) {
                    var r = top[i];
                    var mine = r.phone === S.phone;
                    h += '<div style="display:flex; align-items:center; gap:8px; padding:7px 6px; border-bottom:1px solid rgba(255,255,255,0.05);">';
                    h += '<div style="width:22px; text-align:center; font-weight:900; font-size:0.8rem; color:var(--text-sub);">' + (i + 1) + '</div>';
                    h += '<div style="flex:1; font-size:0.82rem; font-weight:800; color:' + (mine ? 'var(--accent-emerald)' : 'var(--text-main)') + '; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + esc(r.name) + (mine ? ' (أنت)' : '') + '</div>';
                    h += '<div style="font-size:0.82rem; font-weight:900; color:var(--accent-gold);">' + r.stars + ' ★</div>';
                    h += '</div>';
                }
                h += '</div>';
            }
        }

        // صفي وترتيبي
        h += '<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-top:10px; padding:8px 10px; border-radius:10px; background: rgba(16,185,129,0.10); border:1px solid rgba(16,185,129,0.35);">';
        h += '<div style="font-size:0.8rem; font-weight:900; color:var(--text-main);">★ ستارزي: ' + my + '</div>';
        h += '<div style="font-size:0.74rem; font-weight:800; color:var(--text-sub);">' + (rank ? 'المركز ' + rank : (my > 0 ? 'بره أول ' + DEFAULTS.boardSize : 'لسه من غير نجوم')) + '</div>';
        h += '</div>';

        h += '<div style="font-size:0.66rem; color:var(--text-sub); font-weight:700; margin-top:8px; line-height:1.6;">نجمة لكل إجابة صح في التحدي، و+' + (num(S.cfg && S.cfg.fullBonus) || DEFAULTS.fullBonus) + ' بونص للدرجة الكاملة. كل تحدٍ يدّي نجومه مرة واحدة، وبره وقت التحدي الحل تدريب من غير نجوم.</div>';
        h += '</div>';
        return h;
    }

    function render() {
        ensureTab();
        if (!S.phone) return;
        var hub = ensureSlot('hub');
        if (hub) hub.innerHTML = cardHtml(false);
        var lb = ensureSlot('lb');
        if (lb) lb.innerHTML = cardHtml(false);
        var tab = ensureSlot('tab');
        if (tab) tab.innerHTML = cardHtml(false);
    }

    function tick() {
        var el = document.getElementById('stars-countdown');
        if (!el) return;
        var w = windowInfo();
        if (!w.open) {
            var note = document.getElementById('stars-window-note');
            if (note) note.innerHTML = windowNoteHtml();
            return;
        }
        el.textContent = fmtLeft(w.leftMs);
    }

    // بيندر اللوحة لما المستخدم يفتح تاب أوائل الستارز
    window.starsRenderTab = function () {
        try { render(); } catch (e) {}
    };

    // ---------- التشغيل ----------
    function boot() {
        var cu = me();
        if (cu && cu.phone && cu.phone !== S.phone) start(cu.phone);
        // لو اتسجل خروج
        if (!cu && S.phone) { stopListeners(); S.phone = null; S.rows = []; }
    }

    function init() {
        if (S.bootTimer) return;
        S.bootTimer = setInterval(function () {
            try { hookSwitchDCTab(); ensureTab(); enforceTab(); boot(); render(); } catch (e) {}
        }, 1500);
        S.tick = setInterval(function () { try { tick(); } catch (e) {} }, 1000);
        // أول رندر بعد تحميل الصفحة
        setTimeout(function () { try { hookSwitchDCTab(); ensureTab(); boot(); render(); } catch (e) {} }, 800);
    }

    // للاختبار من node (بدون واجهة)
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            calcStars: calcStars,
            insideWindow: insideWindow,
            isFinished: isFinished,
            setCfg: function (c) { S.cfg = c; },
            fmtLeft: fmtLeft
        };
    }

    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
        else init();
    }
})();
