// ==UserScript==
// @name         Wookie Mission Guard
// @namespace    https://github.com/ShavedW00kie/
// @version      1.0.2
// @description  Protect 2,000 mission credits for books. Compare reward values, ammo and local mod ranges on Missions. Includes a small Torn-wide Deck bridge.
// @author       ShavedW00kie (Torn: ThaWookie [2954173] )
// @license      BSD-3-Clause
// @homepageURL  https://github.com/ShavedW00kie/
// @match        https://www.torn.com/*
// @match        https://torn.com/*
// @noframes
// @run-at       document-start
// @grant        GM_info
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @grant        unsafeWindow
// @grant        window.onurlchange
// @connect      api.torn.com
// ==/UserScript==
(function (GM_info) {
    "use strict";
    /* Wookie Mission Guard 1.0.2 | ShavedW00kie | BSD-3-Clause
       Embedded sources: userscript-debugger-module.js 1.0.5 (canonical .js.md),
       Donation UI 1.4 (Deck inline in-game variant), Deck client 1.0.0 / protocol 1.
       Torn API Master Codex 1.0.1, Usage Guide 1.0.1 (2026-12-11),
       Torn OpenAPI 6.29.1 checked 2026-12-22. Deck catalog 1.0.1.
       No remote executable dependencies. All matches outside Missions are for navigation only. */
    if (self !== top || !/^https:\/\/(?:www\.)?torn\.com$/.test(location.origin)) return;
    const NAME = "Wookie Mission Guard", VERSION = "1.0.2", ID = "mission", FLOOR = 2000;
    const destination = "/page.php?sid=missions";
    const onMissions = () => {
        if (location.pathname !== "/page.php") return false;
        const q = new URLSearchParams(location.search);
        return q.getAll("sid").length === 1 && q.get("sid") === "missions" &&
            q.get("view") !== "ajax" && q.get("step") !== "buy";
    };
    let active = null, suspended = false;
    const attempts = [];
    let pausedUntil = 0, vaultQueue = Promise.resolve(), writeQueue = Promise.resolve();
    function navigate() {
        if (suspended || !onMissions()) {
            active?.stop();
            active = null;
        } else if (!active) {
            active = mission();
        }
    }
    function openGuard() {
        if (!onMissions()) {
            if (!navigator.userActivation?.isActive) return false;
            location.assign(destination);
            return true;
        }
        return active?.open() || false;
    }
    // Only presentation commands. The page cannot spend, lower the reserve, read a key or request API data.
    function bridge() {
        const page = typeof unsafeWindow === "object" && unsafeWindow || window;
        const methods = {
            open: openGuard, openApiSettings: openGuard,
            isEnabled: () => true,
            refresh: () => Boolean(onMissions() && active?.redraw()),
            health: () => ({ready:true, version:VERSION, activePage:!!active && onMissions(), reserve:FLOOR})
        };
        const base = {name:NAME, id:ID, ready:true, version:VERSION, missions:location.origin + destination};
        try {
            const fx = typeof cloneInto === "function" && typeof exportFunction === "function" && page !== window;
            const value = fx ? cloneInto(base, page) : base;
            for (const [key, fn] of Object.entries(methods)) {
                value[key] = fx ? exportFunction(() => {
                    const result = fn();
                    return typeof result === "object" ? cloneInto(result, page) : result;
                }, page) : fn;
            }
            Object.defineProperty(page, "ThaWookieMissionRewards", {value:Object.freeze(value), configurable:true});
            page.dispatchEvent(new CustomEvent("ThaWookieMissionRewardsReady"));
        } catch { /* Page policies never disable the independent reserve or Deck client. */ }
    }
    for (const type of ["popstate","hashchange","urlchange"]) window.addEventListener(type,navigate);
    window.navigation?.addEventListener?.("currententrychange", navigate);
    window.addEventListener("pagehide", () => { suspended = true; navigate(); });
    window.addEventListener("pageshow", () => { suspended = false; navigate(); });
    navigate();
    bridge();

    function mission() {
        const MyDebug = initializeModularDebugger(GM_info.script.name);
        const doc = document, events = new AbortController(), signal = events.signal;
        const live = () => !signal.aborted && onMissions() && !suspended;
        const visible = () => live() && !doc.hidden;
        const SCOPE = "#viewMissionsRewardsContainer";
        const CARD = ".rewards-list > li", BALANCE = ".total-mission-points";
        const BUY = '.btn-rewards-action,a[href*="step=buy"],a[data-wmg-lock],[data-action="buy"],[data-action="confirm-buy"],.buy-btn,.buy,.yes,button,[role="button"],input[type=submit],input[type=button]';
        const NF = new Intl.NumberFormat("en-US");
        const stamp = new Intl.DateTimeFormat(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
        const short = new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:1});
        const fmt = n => n == null ? "?" : NF.format(n);
        const usd = n => "$" + fmt(Math.round(n));
        const norm = s => typeof s === "string" ? s.trim().toLowerCase().replace(/\s+/g," ").replace(/[’]/g,"'") : "";
        function digits(v, zero = false) {
            if (typeof v === "string") {
                v = v.trim();
                if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(v)) return null;
                v = Number(v.replaceAll(",",""));
            }
            return Number.isSafeInteger(v) && v >= (zero ? 0 : 1) ? v : null;
        }
        function make(tag, cls, text) {
            const node = doc.createElement(tag);
            if (cls) node.className = cls;
            if (text != null) node.textContent = text;
            return node;
        }
        function put(n, text) { if (n.textContent !== text) n.textContent = text; }
        function listen(n, type, cb, opts = {}) {
            n.addEventListener(type, cb, {...opts,signal});
        }
        function button(label, handler, cls = "") {
            const b = make("button",cls,label);
            b.type = "button";
            listen(b,"click",function(e) { if (e.isTrusted) handler.call(this,e); });
            return b;
        }
        const memo = new WeakMap(), locks = new Map(), badges = new Map();
        let root, balanceNode, ui, deck, pending = null, channel, queued = false, lastReport = "";
        let ready = false, offers = [], selected = null;
        const prefs = {values:true, ammo:true, learn:true, badges:true};
        const mods = new Map();
        const prices = {at:0, ids:new Map(), names:new Map()};
        const ammo = {at:0, byType:new Map()};
        const TTL = {prices:21600000, ammo:300000};
        let apiKey = "", access = null, status = "", storeNote = "", authBusy = false, keySaved = false;
        let generation = 0, requestScope = new AbortController();
        const running = new Map(), tried = new Map(), faults = new Map();
        const prefix = "wmguard.1.";
        const pda = typeof PDA_storage !== "undefined" ? PDA_storage : null;
        const pdHttp = typeof PDA_httpGet === "function" ? PDA_httpGet : null;
        const gm = typeof GM_getValue === "function" && typeof GM_setValue === "function"
            ? {get:GM_getValue,set:GM_setValue,del:typeof GM_deleteValue === "function" ? GM_deleteValue : null}
            : typeof GM !== "undefined" && GM.getValue && GM.setValue
              ? {get:GM.getValue.bind(GM),set:GM.setValue.bind(GM),del:GM.deleteValue?.bind(GM)} : null;
        const canSave = !!gm && !pda && !pdHttp && !window.flutter_inappwebview &&
            /^(Tampermonkey|Violentmonkey|Greasemonkey)$/i.test(GM_info?.scriptHandler || "");
        const validKey = v => typeof v === "string" && /^[a-z0-9]{16}$/i.test(v);

        // Only the player's current shop balance is authoritative. A contract reward is not a balance.
        function balance(zone) {
            if (!zone) return null;
            const nodes = [...zone.querySelectorAll(BALANCE)];
            if (!nodes.length && zone !== doc) nodes.push(...doc.querySelectorAll(BALANCE));
            if (!nodes.length) return null;
            const values = nodes.map(n => digits(n.textContent,true));
            return values.every(v => v === values[0]) ? values[0] : null;
        }
        function parseOffer(card) {
            const raw = card.getAttribute("data-ammo-info");
            const saved = memo.get(card);
            if (saved && saved.raw === raw) return saved.offer;
            let d;
            try { if (raw && raw.length < 200000) d = JSON.parse(raw); } catch { /* shop still rendering */ }
            const name = String(typeof d?.name === "string" ? d.name : typeof d?.title === "string" ? d.title : "").trim().slice(0,140);
            const type = norm(d?.type), group = norm(d?.basicType);
            const kind = type === "weaponupgrade" || group === "upgrade" ? "mod"
                : group === "ammo" ? "ammo" : group === "item" || group === "book" || type === "book" ? "item" : "unknown";
            // d.id is Torn's rotating slot, not a catalog ID. An item image holds the catalog ID.
            const ids = [d?.image,d?.itemID,d?.itemId].map(v=>digits(v)).filter(Boolean);
            const item = kind === "item" ? ids[0] || null : null;
            const offer = {kind, name, type, group, item, slot:digits(d?.id,true),
                cost:digits(d?.points), quantity:digits(d?.amount ?? 1), special:norm(d?.label) === "special-offer",
                round:typeof d?.ammoType === "string" ? d.ammoType.trim().slice(0,60) : "",
                size:typeof d?.title === "string" ? d.title.trim().slice(0,120) : name,
                conflict:kind === "item" && ids.some(id=>id!==item)};
            memo.set(card,{raw,offer});
            return offer;
        }
        function isBook(o) {
            if (o.kind !== "item" || o.conflict) return false;
            // Official subscriber book IDs, including both titles introduced in May 2026.
            if (o.item >= 744 && o.item <= 787) return true;
            if (/^(?:weapon|temp|temporary|armou?r|ammo|weaponupgrade)$/.test(o.type)) return false;
            if (o.type === "book" || o.group === "book") return true;
            // A title is useful for a new release without a lookup. Bare "Book" is a temporary weapon.
            if (/^book\s*:\s*\S/i.test(o.name)) return true;
            const known = o.item && prices.ids.get(o.item);
            return !!(prices.trusted && known?.book && norm(known.name) === norm(o.name));
        }
        function rate(o, total, mismatch) {
            const book = isBook(o);
            if (total == null || !o.cost || mismatch || o.conflict)
                return {book,ok:false,short:"Check data",reason:"Waiting for a consistent balance, price and reward."};
            if (pending !== null && total > pending)
                return {book,ok:false,short:"Updating",reason:"Waiting for Torn to update your balance. Reload if it stays unchanged."};
            const left = total - o.cost, need = (book ? 0 : FLOOR) - left;
            if (need > 0) return {book,ok:false,short:"Need " + fmt(need),
                reason:"Need " + fmt(need) + " more credits" + (book ? " to buy this book." : " to keep 2,000 for books.")};
            return {book,ok:true,short:book ? "Book" : "Within budget",
                reason:(book ? "Book exception. " : "") + fmt(left) + " credits left after purchase."};
        }
        function inconsistent(card,o) {
            // During a slot swap the label, confirmation target and JSON can change in separate mutations.
            for (const n of card.querySelectorAll(".confirm-wrap .points,.act-wrap .details .title,.act-wrap button[aria-label]")) {
                const text = n.getAttribute("aria-label") || n.textContent;
                const m = text.match(/(?:^|\s)([\d,]+)\s+(?:mission\s+)?credits?\b/i);
                if (m && digits(m[1]) !== o.cost) return true;
                if (!m && /\bcredits?\b/i.test(text)) return true;
            }
            for (const a of card.querySelectorAll("a.yes,a.btn-rewards-action,a[data-wmg-lock],a[href*='step=buy']")) {
                const url = a.getAttribute("href") || locks.get(a)?.href;
                if (!url || !url.includes("step=buy")) continue;
                try {
                    const target = new URL(url, location.href), q = target.searchParams;
                    if (target.origin !== location.origin || target.pathname !== "/page.php" || q.get("sid") !== "missions") return true;
                    if (o.slot != null && q.has("rewardID") && digits(q.get("rewardID"),true) !== o.slot) return true;
                    if (o.item && q.has("itemID") && digits(q.get("itemID")) !== o.item) return true;
                } catch { return true; }
            }
            return false;
        }
        const ignore = '.no,.cancel,.close,[data-action="cancel"],[data-wmg],#wmg-reserve,#wmg-settings,#wdc-host';
        function action(node) {
            if (!node || node.closest(ignore)) return "";
            const label = norm(node.matches("input") ? node.value : node.textContent);
            if (/^(?:no|cancel|back|close|info|details|view|next|previous)\b/.test(label)) return "";
            if (node.matches('.actions .yes,.btn-rewards-action,[data-action="confirm-buy"],a[href*="step=buy"]') ||
                locks.get(node)?.href?.includes("step=buy") || /^(?:yes|confirm)(?:\b|$)/.test(label)) return "confirm";
            if (node.matches('[data-action="buy"],.buy-btn,.buy') || /^(?:buy|purchase|redeem)\b/.test(label) ||
                /\bfor [\d,]+ (?:mission )?credits?\b/i.test(node.getAttribute("aria-label") || "") ||
                (node.matches(".act-wrap button.torn-btn") && !label)) return "buy";
            return "";
        }
        // Only undo attributes we installed. In particular never call removeAttribute on a Torn-disabled button.
        function release(node) {
            const prev = locks.get(node);
            if (!prev) return;
            const restoreLink = prev.href && !node.hasAttribute("href") && (!node.isConnected || action(node)==="confirm");
            locks.delete(node);
            if (node.getAttribute("disabled") === "wmg") node.removeAttribute("disabled");
            if (node.getAttribute("aria-disabled") === "true" && prev.aria !== "true") {
                if (prev.aria == null) node.removeAttribute("aria-disabled");
                else node.setAttribute("aria-disabled",prev.aria);
            }
            if (restoreLink) node.setAttribute("href",prev.href);
            if (node.title === prev.hint) {
                if (prev.title == null) node.removeAttribute("title");
                else node.title = prev.title;
            }
            node.removeAttribute("data-wmg-lock");
        }
        function secure(node, reason) {
            let prev = locks.get(node);
            if (!prev) {
                prev = {aria:node.getAttribute("aria-disabled"),title:node.getAttribute("title")};
                locks.set(node,prev);
            }
            if (!node.hasAttribute("data-wmg-lock")) node.setAttribute("data-wmg-lock","");
            if (node.matches("input,button") && !node.disabled) node.setAttribute("disabled","wmg");
            if (node.matches("a[href]")) {
                prev.href = node.getAttribute("href");
                node.removeAttribute("href"); // also prevents "open in new tab" while locked
            }
            if (node.getAttribute("aria-disabled") !== "true") node.setAttribute("aria-disabled","true");
            prev.hint = "Mission Shop Reserve · " + reason;
            if (node.title !== prev.hint) node.title = prev.hint;
        }
        function inside(e) {
            const el = e.target?.nodeType === 1 ? e.target : e.target?.parentElement;
            if (!el || el.closest(ignore)) return null;
            const card = el.closest(CARD);
            const zone = el.closest(SCOPE) || el.closest(".rewards-wrap") || card?.closest(".rewards-list")?.parentElement;
            if (!zone) return null;
            return {el,card,zone};
        }
        function guard(e) {
            if (!live() || (e.type === "keydown" && !["Enter"," ","Spacebar"].includes(e.key))) return;
            const tap = inside(e);
            if (!tap) return;
            const {el,card,zone} = tap;
            if (root?.isConnected && !root.contains(el) && !el.closest(SCOPE)) return;
            const form = e.type === "submit";
            let node = form ? e.submitter || el.querySelector(BUY) : el.closest(BUY);
            if (!node && !form) node = el.closest(".act-wrap .btn-wrap,.act-wrap .btn")?.querySelector("button");
            let stage = node && action(node);
            if (form && !stage && card && !e.submitter) stage = "confirm";
            if (!stage || (node && !zone.contains(node))) return;
            const total = balance(zone);
            const from = card || node?.closest(CARD);
            const offer = from ? parseOffer(from) : null;
            const result = offer ? rate(offer,total,inconsistent(from,offer)) : {ok:false,reason:"Unable to identify that reward."};
            if (!result.ok) {
                if (e.type !== "touchstart" && e.type !== "pointerdown" && e.cancelable) e.preventDefault();
                e.stopImmediatePropagation();
                if (node && stage && node.matches(BUY)) secure(node,result.reason);
                if (e.type === "click" || form || e.type === "keydown") MyDebug.log({event:"Purchase blocked",count:1});
                schedule();
                return;
            }
            // Never synthesize a click. BUY reveals the site's question. Only a final Yes starts a hold.
            const submitClick = !form && node?.form && node.type==="submit";
            if ((stage === "confirm" || form) && !submitClick && (e.type === "click" || form) && !node?.disabled &&
                node?.getAttribute("aria-disabled") !== "true") {
                // A partially animated decrease must not release a second purchase early.
                pending = total - offer.cost;
                try { channel?.postMessage("review"); } catch { /* optional peer protection */ }
                MyDebug.log({event:"Awaiting shop balance"});
                schedule();
            }
        }
        for (const type of ["pointerdown","pointerup","touchstart","touchend","mousedown","mouseup","click","auxclick","keydown","submit"]) {
            listen(window,type,guard,{capture:true,passive:false});
        }
        function connectPeers() {
            try {
                channel = new BroadcastChannel("wmg-shop-v1");
                channel.onmessage = e => {
                    if (!live()) return;
                    if (e.data === "review") {
                        if (lastTotal != null && pending == null) pending = lastTotal - 1;
                        schedule();
                    } else if (e.data === "api") debit(false);
                };
            } catch { /* optional on older WebViews */ }
        }

        // Nonsecret preferences, public catalog and observed min/max. No account data in page storage.
        const storage = pda?.getMany && pda?.setMany ? "PDA native" : pda?.get && pda?.set ? "PDA native" :
            gm ? "Userscript manager" : "Browser";
        async function readPublic() {
            const names = ["prefs","ranges","items"].map(k=>prefix+k);
            if (storage === "PDA native" && pda.getMany) return pda.getMany(names);
            const reader = async k => {
                if (storage === "PDA native") return pda.get(k,null);
                if (gm) return gm.get(k,null);
                try { return JSON.parse(localStorage.getItem(k)); } catch { return null; }
            };
            return Object.fromEntries(await Promise.all(names.map(async k=>[k,await reader(k)])));
        }
        function failedStore() {
            storeNote = "Local storage failed. Changes may last only on this page.";
            if (ui) put(ui.storage,storeNote);
            MyDebug.log({event:"Storage unavailable"},"WARN");
        }
        function savePublic(values) {
            const batch = Object.fromEntries(Object.entries(values).map(([k,v])=>[prefix+k,v]));
            writeQueue = writeQueue.then(async () => {
                if (storage === "PDA native" && pda.setMany) {
                    if (await pda.setMany(batch) === false) throw Error();
                    return;
                }
                for (const [k,v] of Object.entries(batch)) {
                    if (storage === "PDA native") { if (await pda.set(k,v) === false) throw Error(); }
                    else if (gm) { if (await gm.set(k,v) === false) throw Error(); }
                    else localStorage.setItem(k,JSON.stringify(v));
                }
            }).catch(failedStore);
        }
        function vault(value,expected) {
            if (!canSave) return Promise.resolve("");
            const name = prefix + "secret";
            const next = vaultQueue.then(async () => {
                if (value === undefined) return gm.get(name,"");
                if (expected !== undefined && await gm.get(name,"") !== expected) return "";
                if (value === "" && gm.del) await gm.del(name);
                else if (await gm.set(name,value) === false) throw Error();
                if ((await gm.get(name,"") || "") !== value) throw Error();
                return value;
            });
            vaultQueue = next.catch(()=>{});
            return next;
        }
        function restoreMods(rows) {
            if (!Array.isArray(rows)) return;
            for (const row of rows.slice(0,350)) {
                if (!Array.isArray(row) || row.length!==3 || typeof row[0] !== "string" || row[0].length>150) continue;
                const [name,lo,hi] = row;
                if (digits(lo) && digits(hi) && lo<=hi) mods.set(name,[Number(lo),Number(hi)]);
            }
        }
        const rangeKey = (o,special) => (special ? "S:" : "N:") + norm(o.name);
        function persistMods() { savePublic({ranges:Array.from(mods,([k,v])=>[k,...v])}); }
        function learn(rows) {
            if (!ready || !prefs.learn) return;
            let changed = false;
            for (const {offer:o, mismatch} of rows) {
                if (o.kind !== "mod" || !o.name || !o.cost || mismatch) continue;
                const key = rangeKey(o,o.special);
                const [lo,hi] = mods.get(key) || [Infinity,0];
                if (o.cost >= lo && o.cost <= hi) continue;
                mods.set(key,[Math.min(lo,o.cost),Math.max(hi,o.cost)]);
                changed = true;
            }
            if (changed) persistMods();
        }
        function range(o,s) {
            const v = mods.get(rangeKey(o,s));
            return !v ? "unseen" : v[0] === v[1] ? fmt(v[0]) : fmt(v[0]) + " to " + fmt(v[1]);
        }

        function invalidKey(rejected) {
            if (!canSave || !validKey(rejected)) return;
            void vault("",rejected).catch(()=>{
                if (live()) { status += " Remove the invalid saved key in your manager."; inform(); }
            });
        }

        // Three fixed GETs. No arbitrary URL, no key in a query or channel, no gameplay requests.
        const paths = Object.freeze({info:"/v2/key/info",prices:"/v2/torn/items?cat=All",ammo:"/v2/user/ammo"});
        function fault(message, code = -1) { return Object.assign(new Error(message),{code,display:message}); }
        function debit(send) {
            const now = Date.now();
            while (attempts.length && attempts[0] <= now - 60000) attempts.shift();
            if (send && (attempts.length >= 8 || pausedUntil > now))
                throw fault("Requests paused. Wait a minute, then refresh.");
            if (attempts.length < 8) attempts.push(now);
            if (send) { try { channel?.postMessage("api"); } catch {} }
        }
        function wire(url,headers,cancel) {
            return new Promise((resolve,reject) => {
                let handle, done = false;
                const controller = new AbortController();
                const finish = (ok,result) => {
                    if (done) return;
                    done = true;
                    clearTimeout(deadline);
                    cancel.removeEventListener("abort",abort);
                    if (!ok) {
                        reject(fault("No response from Torn. Check the connection and refresh."));
                        controller.abort();
                        try { handle?.abort?.(); } catch {}
                    } else resolve(result);
                };
                const pass = v=>finish(true,v), abort = ()=>finish(false);
                const deadline = setTimeout(abort,15000); // network deadline only
                if (cancel.aborted) return abort();
                cancel.addEventListener("abort",abort,{once:true});
                try {
                    const gmHttp = typeof GM_xmlhttpRequest === "function" ? GM_xmlhttpRequest :
                        typeof GM !== "undefined" && GM.xmlHttpRequest?.bind(GM);
                    if (pdHttp) {
                        Promise.resolve(pdHttp(url,headers)).then(pass,abort);
                    } else if (gmHttp) {
                        handle = gmHttp({method:"GET",url,headers,anonymous:true,redirect:"error",timeout:15000,
                            onload:pass,onabort:abort,onerror:abort,ontimeout:abort});
                        handle?.then?.(pass,abort);
                    } else {
                        fetch(url,{method:"GET",headers,credentials:"omit",referrerPolicy:"no-referrer",
                            cache:"no-store",redirect:"error",signal:controller.signal})
                            .then(async r=>({status:r.status,responseText:await r.text(),responseHeaders:r.headers,finalUrl:r.url}))
                            .then(pass,abort);
                    }
                } catch { abort(); }
            });
        }
        function header(h,key) {
            if (!h) return "";
            if (typeof h.get === "function") return h.get(key) || "";
            if (typeof h === "string") return h.split(/\r?\n/).find(line=>line.toLowerCase().startsWith(key+":"))?.slice(key.length+1).trim() || "";
            return String(Object.entries(h).find(([k])=>k.toLowerCase()===key)?.[1] || "");
        }
        async function getData(resource,key,cancel) {
            if (!visible() || cancel.aborted || !validKey(key) || !Object.hasOwn(paths,resource)) throw fault("Open Missions and try again.");
            debit(true);
            const path = paths[resource], url = "https://api.torn.com" + path, start = performance.now();
            let http = 0, code = -1;
            try {
                const reply = await wire(url,{Accept:"application/json",Authorization:"ApiKey "+key,"X-Http-Status-Codes":"true"},cancel);
                if (cancel.aborted || !live()) throw fault("Request canceled.");
                http = Number(reply?.status ?? reply?.statusCode);
                if (reply?.finalUrl && new URL(reply.finalUrl).origin !== "https://api.torn.com") throw fault("Unexpected API destination.");
                const headers = reply?.responseHeaders || reply?.headers;
                const body = reply?.responseText ?? reply?.body ?? reply?.response ?? reply?.data;
                let data;
                try { data = typeof body === "string" ? JSON.parse(body) : body; } catch {}
                const failed = Boolean(data && typeof data === "object" && Object.hasOwn(data,"error"));
                code = failed ? (digits(data.error?.code,true) ?? -1) : -1;
                if (code === 8) {
                    pausedUntil = Infinity;
                    throw fault("Torn blocked this IP. API stopped. Check the cause before reloading.",code);
                }
                if (code === 14) {
                    pausedUntil = Date.now() + 86400000;
                    throw fault("Daily allowance exhausted. API reads stopped.",code);
                }
                if (http === 429 || [5,9,11].includes(code)) {
                    const retry = header(headers,"retry-after");
                    const delay = Number(retry) * 1000 || Date.parse(retry) - Date.now() || 0;
                    pausedUntil = Math.max(pausedUntil,Date.now()+Math.max(60000,delay));
                    throw fault("Torn has paused requests. Wait for the limit to reset.",code);
                }
                if (failed) {
                    const msg = {2:"Invalid key. Enter a replacement.",13:"Key inactive. Check your Torn key settings.",
                        16:"Missing permission for this selection.",18:"Resume this key in Torn first.",
                        22:"API version mismatch.",23:"Selection unavailable in this version."};
                    throw fault(msg[code] || "Torn API error " + code + ".",code);
                }
                const type = header(headers,"content-type");
                if (!(http>=200 && http<300)) throw fault("Torn request failed" + (http ? " (HTTP " + http + ")." : "."));
                if (!data || typeof data !== "object" || Array.isArray(data) || (type && !/json/i.test(type)))
                    throw fault("Unexpected Torn response. Try again later.");
                code = null;
                return data;
            } finally {
                MyDebug.log({event:"Torn read",path:path.split("?")[0],status:http||0,code,duration:Math.round(performance.now()-start)},code==null?"INFO":"WARN");
            }
        }
        function installPrices(list,at,trusted) {
            if (!Array.isArray(list) || !list.length || list.length>15000) return false;
            const ids = new Map(), names = new Map();
            for (const row of list) {
                if (!Array.isArray(row) || !digits(row[0]) || typeof row[1]!=="string" || !row[1].trim() || row[1].length>180 ||
                    (row[2]!=null && !digits(row[2],true)) || typeof row[3]!=="boolean") return false;
                const rec = {id:Number(row[0]),name:row[1],price:digits(row[2]),book:row[3]};
                ids.set(rec.id,rec);
                const k = norm(rec.name);
                names.set(k,names.has(k) ? null : rec);
            }
            Object.assign(prices,{ids,names,at,trusted});
            return true;
        }
        function installAmmo(items) {
            if (!Array.isArray(items)) return false;
            const map = new Map();
            for (const item of items) {
                if (!norm(item?.name) || !Array.isArray(item.types)) return false;
                for (const t of item.types) {
                    const qty = digits(t?.quantity,true);
                    if (qty == null || !norm(t?.name)) return false;
                    const k = norm(item.name) + "|" + norm(t.name);
                    map.set(k,(map.get(k)||0) + qty);
                }
            }
            Object.assign(ammo,{byType:map,at:Date.now()});
            return true;
        }
        function clearPrivate() {
            generation++;
            requestScope.abort();
            requestScope = new AbortController();
            authBusy = false;
            running.clear(); tried.clear(); faults.clear();
            ammo.at = 0; ammo.byType.clear();
            access = null; apiKey = "";
        }
        function currentOwner() {
            const id = doc.querySelector("script[uid]")?.getAttribute("uid") ||
                doc.querySelector("#sidebarroot [data-user-id].user-information")?.getAttribute("data-user-id");
            return digits(id);
        }
        function ownerOk(a) {
            const player = currentOwner();
            return !player || a?.owner === player;
        }
        function rights(data) {
            const info = data?.info, selections = info?.selections, owner = digits(info?.user?.id);
            if (!owner || !Array.isArray(selections?.user) || !Array.isArray(selections?.torn)) throw fault("Key permissions unavailable.");
            const found = {owner,prices:selections.torn.some(v=>norm(v)==="items"),ammo:selections.user.some(v=>norm(v)==="ammo")};
            if (!ownerOk(found)) throw fault("This key belongs to a different player.");
            return found;
        }
        function describe(a) {
            return "Prices " + (a.prices?"allowed":"unavailable") + " · Ammo " + (a.ammo?"allowed":"unavailable") + ".";
        }
        function hint(err) { return err?.display || "Check access and retry."; }
        function validate(v,mode) {
            if (authBusy || !ready || !visible()) return;
            if (!validKey(v)) { status = "Enter all 16 letters and digits."; inform(); return; }
            authBusy = true;
            const turn = generation;
            status = "Checking permissions…"; inform();
            void (async () => {
                try {
                    const result = rights(await getData("info",v,requestScope.signal));
                    if (!live() || turn!==generation) return;
                    if (mode === "test") { status = "Test only. " + describe(result); return; }
                    if (!result.prices && !result.ammo) throw fault("This key has neither torn.items nor user.ammo.");
                    clearPrivate();
                    apiKey = v; access = result;
                    const applied = generation;
                    keySaved = mode === "restore";
                    status = describe(result);
                    if (mode === "save" && canSave) {
                        authBusy = true;
                        try {
                            await vault(v);
                            if (!live() || applied!==generation) return;
                            keySaved = true;
                        } catch {
                            if (applied!==generation) return;
                            status += " Save failed. The previous saved key may still exist.";
                        } finally {
                            if (applied===generation) authBusy = false;
                        }
                    }
                    if (live() && applied===generation) {
                        ui?.clearInput();
                        schedule();
                    }
                } catch (err) {
                    if (!live() || turn!==generation) return;
                    if (mode==="restore" || (v===apiKey && [2,8,10,13,18].includes(err.code))) {
                        if (err.code === 2) invalidKey(v);
                        clearPrivate();
                        if (mode==="restore" && ![2,8,10,13,18].includes(err.code)) apiKey = v;
                    }
                    status = hint(err);
                } finally {
                    if (turn===generation) authBusy = false;
                    if (live()) { inform(); schedule(); }
                }
            })();
        }
        async function forget() {
            clearPrivate();
            keySaved = false;
            if (ui) ui.clearInput();
            status = "Key cleared. Owned ammo removed.";
            schedule(); inform();
            const turn = generation;
            try { await vault(""); }
            catch {
                if (turn===generation) status = "Session cleared. Removing the saved key failed. Check your manager.";
            }
            if (live()) inform();
        }
        function updateData(resource,force) {
            if (!access?.[resource] || !visible() || !apiKey || running.has(resource)) return;
            const dataSet = resource==="prices" ? prices : ammo;
            const age = Date.now() - dataSet.at;
            if (!force && (age<TTL[resource] && age>=0 && dataSet.at || faults.has(resource))) return;
            if (Date.now()-(tried.get(resource) || 0) < 30000) return;
            const turn = generation;
            tried.set(resource,Date.now());
            running.set(resource,turn); faults.delete(resource);
            inform();
            void (async () => {
                try {
                    const data = await getData(resource,apiKey,requestScope.signal);
                    if (!live() || turn !== generation || !ownerOk(access)) return;
                    if (resource==="prices") {
                        const list = Array.isArray(data.items) && data.items.map(x=>[x?.id,x?.name,
                            x?.is_tradable===false ? null : x?.value?.market_price, x?.type==="Book"]);
                        const at = Date.now();
                        if (!installPrices(list,at,true)) throw fault("Item catalog unavailable.");
                        savePublic({items:{list,at}});
                    } else if (!installAmmo(data.ammo)) throw fault("Ammo data unavailable.");
                } catch (err) {
                    if (turn!==generation || !live()) return;
                    if ([2,8,10,13,18].includes(err.code)) {
                        if (err.code === 2) invalidKey(apiKey);
                        clearPrivate(); status = hint(err);
                    }
                    else faults.set(resource,hint(err));
                } finally {
                    if (running.get(resource)===turn) running.delete(resource);
                    if (live()) { inform(); schedule(); }
                }
            })();
        }
        function refreshData(force=false) {
            if (!visible() || !ready || !offers.length || !apiKey || authBusy) return;
            if (!access) {
                if (force || !status) validate(apiKey,"restore");
                return;
            }
            if (!ownerOk(access)) {
                clearPrivate(); status = "Player changed. Use the matching key."; inform(); return;
            }
            if (prefs.values && offers.some(r=>r.offer.kind==="item" && !r.result.book)) updateData("prices",force);
            if (prefs.ammo && offers.some(r=>r.offer.kind==="ammo")) updateData("ammo",force);
        }
        async function restore() {
            try {
                await writeQueue;
                const data = await readPublic();
                if (!live()) return;
                const saved = data?.[prefix+"prefs"];
                for (const k of Object.keys(prefs)) if (typeof saved?.[k]==="boolean") prefs[k] = saved[k];
                restoreMods(data?.[prefix+"ranges"]);
                const cache = data?.[prefix+"items"];
                if (cache && digits(cache.at) && cache.at<=Date.now()) {
                    if (Date.now()-cache.at<TTL.prices) installPrices(cache.list,cache.at,false);
                    else savePublic({items:null});
                }
            } catch { failedStore(); }
            if (!live()) return;
            if (canSave) {
                try {
                    const key = await vault();
                    if (!live()) return;
                    if (validKey(key)) { apiKey = key; keySaved = true; }
                } catch { status = "Saved key unavailable. Enter it to use this session."; }
            }
            if (!live()) return;
            ready = true;
            inform(); schedule();
        }

        function timestamp(at) {
            return at ? stamp.format(at) : "no data";
        }
        function features(o,result) {
            if (result.book) return ["Book","Can use the reserve. Torn books have no resale estimate."];
            if (o.kind === "ammo") {
                const label = [o.size || o.name,o.round].filter(Boolean).join(" · ");
                if (!prefs.ammo) return ["Ammo",label];
                const options = [o.size,o.name].map(x=>norm(x)+"|"+norm(o.round));
                const found = options.find(k=>ammo.byType.has(k));
                const count = ammo.at && ownerOk(access) && found ? ammo.byType.get(found) : null;
                const stale = ammo.at && (faults.has("ammo") || Date.now()-ammo.at>=TTL.ammo);
                const what = count!=null ? (stale?"Last ":"Owned ") + fmt(count) : "Ammo ?";
                return [what,label + " · " + (count==null ? "Ownership unavailable" :
                    what + " as of " + timestamp(ammo.at) + (currentOwner() ? "" : " for the key owner"))];
            }
            if (o.kind === "mod") {
                const r = range(o,o.special);
                return [(o.special?"S ":"N ") + (r==="unseen"?"?":r.replace(" to ","–")),
                    "Normal " + range(o,false) + " · Special " + range(o,true) + " · Local offers only"];
            }
            if (o.kind !== "item" || !prefs.values) return [result.short,""];
            const known = o.item ? prices.ids.get(o.item) : prices.names.get(norm(o.name));
            if (!known?.price || !o.quantity || o.conflict || !Number.isSafeInteger(known.price*o.quantity))
                return [result.short,"No market estimate."];
            const amount = known.price * o.quantity, per = o.cost ? amount / o.cost : null;
            const stale = faults.has("prices") || Date.now()-prices.at>=TTL.prices;
            return [(stale?"~":"")+(per==null?"?":"$"+short.format(per)+"/cr"),
                (stale?"Last estimate ":"Estimate ")+usd(amount)+" · "+usd(known.price)+" each"+
                (per==null ? "" : " · "+usd(per)+" per credit")+" · "+timestamp(prices.at)];
        }
        function makeSettings() {
            const panel = make("section"); panel.id = "wmg-settings"; panel.hidden = true;
            const heading = make("div","wmg-line");
            const close = button("Close",() => {
                if (!deck?.close()) { panel.hidden = true; input.value = ""; ui.launch.focus(); }
            });
            heading.append(make("strong","","Reward settings"),close);
            const checks = {}, options = make("div","wmg-options");
            for (const [k,label] of Object.entries({badges:"Show card labels",values:"Estimate market value",ammo:"Show owned ammo",learn:"Learn mod prices"})) {
                const field = make("label"), check = make("input"); check.type = "checkbox"; check.disabled=true;
                listen(check,"change",function(e){
                    if (!e.isTrusted || !ready) { check.checked = prefs[k]; return; }
                    prefs[k] = check.checked;
                    savePublic({prefs:{...prefs}});
                    schedule();
                });
                field.append(check,doc.createTextNode(label)); checks[k] = check; options.append(field);
            }
            const storageLine = make("p","wmg-muted");
            const clearRanges = button("Reset mod ranges",function(){
                if (!window.confirm("Erase the observed mod ranges on this device? If learning is on, current offers will start new ranges.")) return;
                mods.clear(); persistMods(); schedule();
            });
            const dataLine = make("div","wmg-line");
            dataLine.append(storageLine,clearRanges);
            const auth = make("div","wmg-auth");
            const policy = make("dl","wmg-policy");
            const copy = [
                ["Data storage","Public prices cached for 6 hours, replaced or discarded on reuse. Ammo in memory for 5 minutes between refreshes. Preferences and ranges stay until reset."],
                ["Sharing","Torn API only. No external analytics. Other open Missions tabs receive only refresh and rate signals."],
                ["Purpose","Compare reward value and the key owner’s ammunition. The 2,000 reserve always works offline."],
                ["Key storage",canSave ? "Saved in the userscript manager until cleared. Sent only to Torn." : "This page session only. Sent only to Torn."],
                ["Key access","Public for torn.items. Minimal adds user.ammo. Custom can grant either or both. Tests use key.info."],
            ];
            for (const [name,value] of copy) {
                const entry = make("div"); entry.append(make("dt","",name),make("dd","",value)); policy.append(entry);
            }
            const builder = make("a","","Create a scoped Torn key ↗");
            builder.href = "https://www.torn.com/preferences.php#tab=api?step=addNewKey&title=Wookie%20Mission%20Guard&user=ammo&torn=items";
            builder.target = "_blank"; builder.rel = "noopener noreferrer";
            const authTitle = make("div","wmg-line");
            authTitle.append(make("strong","","Optional Torn API"),builder);
            const inputWrap = make("div","wmg-input");
            const secureBox = inputWrap.attachShadow({mode:"closed"});
            const input = make("input");
            input.type = "password"; input.autocomplete = "off"; input.spellcheck=false;
            input.setAttribute("autocapitalize","none"); input.setAttribute("aria-label","16-character Torn API key");
            input.placeholder = "16-character Torn API key";
            input.style.cssText="width:100%;box-sizing:border-box;color:#f2fbff;background:#07131c;border:1px solid #497286;border-radius:7px;padding:10px;font:16px system-ui;min-height:42px";
            secureBox.append(input);
            const test = button("Test",()=>validate(input.value.trim() || apiKey,"test"));
            const save = button(canSave?"Save key":"Save for session",()=>validate(input.value.trim(),"save"),"wmg-accent");
            const clear = button("Clear key",()=>{void forget();});
            const controls = make("div","wmg-line wmg-left");
            controls.append(inputWrap,test,save,clear);
            const feedback = make("p","wmg-feedback"); feedback.setAttribute("role","status");
            auth.append(authTitle,policy,controls,feedback);
            const local = make("div","wmg-line wmg-left wd-local-debug");
            const debug = button("🪲",()=>MyDebug.toggleView());
            debug.setAttribute("aria-label","View debug log"); debug.title="View debug log";
            local.append(debug,button("📋 Copy Logs to Clipboard",function(){void MyDebug.copy(this);}),deckSupport(ID));
            panel.append(heading,options,dataLine,auth,local);
            return {panel,checks,storage:storageLine,feedback,test,save,clear,clearRanges,clearInput:()=>{input.value="";}};
        }
        function showSettings() {
            if (!ui || !visible()) return false;
            if (!deck?.select()) {
                ui.panel.hidden = false;
                ui.panel.scrollIntoView?.({block:"nearest"});
            }
            return true;
        }
        function makeUI() {
            const bar = make("section");
            bar.id = "wmg-reserve"; bar.setAttribute("aria-label","Mission Shop Reserve");
            const head = make("div","wmg-line"), brand = make("div","wmg-brand");
            brand.append(make("span","wmg-icon","W"),make("strong","","Mission Shop Reserve"));
            const launch = button("Settings",()=>showSettings());
            const refresh = button("Refresh",function(){
                schedule();
                if (!apiKey) { put(ui.line,"Rechecked offers · API optional"); return; }
                refreshData(true);
                if (!running.size && !authBusy) {
                    put(ui.line,"Shop rechecked · API cooldown 30s per selection");
                }
            });
            const buttons = make("div","wmg-actions"); buttons.append(refresh,launch); head.append(brand,buttons);
            const metrics = make("div","wmg-metrics");
            const values = ["Balance","Book reserve","Spendable"].map(label=>{
                const cell = make("div"), v = make("strong","","?");
                cell.append(make("span","",label),v); metrics.append(cell); return v;
            });
            const track = make("div","wmg-track"), fill=make("div"); track.append(fill);
            const note = make("div","wmg-note"); note.setAttribute("role","status");
            const lower = make("div","wmg-line");
            const details = button("Reward details",function(){
                ui.list.hidden = !ui.list.hidden;
                this.setAttribute("aria-expanded",String(!ui.list.hidden));
                this.textContent=ui.list.hidden?"Reward details":"Hide details";
            },"wmg-details");
            details.setAttribute("aria-expanded","false"); details.setAttribute("aria-controls","wmg-list");
            const line = make("span","wmg-muted"); const api = button("Add API key",showSettings,"wmg-link");
            lower.append(details,line,api);
            const list = make("div","wmg-list"); list.id="wmg-list"; list.hidden=true;
            const opts = makeSettings();
            bar.append(head,metrics,track,note,lower,list,opts.panel);
            const css = make("style");
            css.textContent = `#wmg-reserve,#wmg-settings {
  box-sizing:border-box; font:13px/1.45 system-ui,-apple-system,sans-serif; font-variant-numeric:tabular-nums;
  color:#edf7fc; text-shadow:none; text-align:left; color-scheme:dark; overflow-wrap:anywhere;
  background:#0b1924; border:1px solid #315466; border-radius:12px; padding:12px 14px;
}
#wmg-reserve {margin:12px 0 8px;clear:both;width:100%}
#wmg-settings {margin-top:10px;background:#102332}
:is(#wmg-reserve,#wmg-settings) * {box-sizing:border-box}
:is(#wmg-reserve,#wmg-settings) [hidden],#wmg-settings[hidden] {display:none!important}
:is(#wmg-reserve,#wmg-settings) :is(strong,b) {font-weight:700;color:inherit}
:is(#wmg-reserve,#wmg-settings) .wmg-line,.wmg-brand,.wmg-actions {display:flex;align-items:center;gap:6px 10px;flex-wrap:wrap;justify-content:space-between}
:is(#wmg-reserve,#wmg-settings) .wmg-left {justify-content:flex-start}
#wmg-reserve .wmg-brand {font-size:15px;letter-spacing:-.2px}
#wmg-reserve .wmg-icon {display:grid;place-items:center;width:27px;height:29px;font:bold 16px system-ui;clip-path:polygon(50% 0,100% 14%,93% 71%,50% 100%,7% 71%,0 14%);color:#06252b;background:#75ebef}
:is(#wmg-reserve,#wmg-settings) button {
  font:600 13px/1.25 system-ui,sans-serif; letter-spacing:0; display:inline-flex;align-items:center;justify-content:center;
  color:#eaf8ff; background:#1a394b; border:1px solid #42667a; box-shadow:none;
  padding:7px 11px; cursor:pointer; border-radius:7px; min-height:36px; touch-action:manipulation; text-transform:none; text-shadow:none;
}
:is(#wmg-reserve,#wmg-settings) :is(button,a,input,summary):focus-visible {outline:2px solid #8af9fe;outline-offset:2px}
:is(#wmg-reserve,#wmg-settings) button:disabled {opacity:.55;cursor:default}
:is(#wmg-reserve,#wmg-settings) button:active {background:#28546b}
:is(#wmg-reserve,#wmg-settings) :is(.wmg-link,.wmg-details) {background:transparent;border:0;color:#85f1f1;min-height:32px;padding:3px 0}
#wmg-reserve .wmg-details::after {content:'▾';padding-left:6px}
#wmg-reserve .wmg-details[aria-expanded=true]::after {content:'▴'}
#wmg-reserve .wmg-metrics {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0;margin:12px 0 8px}
#wmg-reserve .wmg-metrics>div {display:grid;gap:2px;align-content:start;padding-left:14px;border-left:1px solid #345062}
#wmg-reserve .wmg-metrics>div:first-child {padding:0;border:none}
#wmg-reserve .wmg-metrics span {color:#b5cddb;font-size:12px;font-weight:500}
#wmg-reserve .wmg-metrics strong {font-size:22px;line-height:1.2;letter-spacing:-.4px}
#wmg-reserve .wmg-metrics>div:last-child strong,#wmg-reserve [data-state=ok] .wmg-reason {color:#83f2e4}
#wmg-reserve .wmg-track {height:4px;overflow:hidden;border-radius:4px;background:#2d4654}
#wmg-reserve .wmg-track>div {height:100%;background:#61dad5}
#wmg-reserve .wmg-note {color:#ceebf5;margin:8px 0 3px}
#wmg-reserve .wmg-note[data-state=warn],#wmg-reserve [data-state=lock] .wmg-reason {color:#ffd090}
:is(#wmg-reserve,#wmg-settings) .wmg-muted {font-size:12px;line-height:1.5;color:#b1c9da;margin:0}
#wmg-reserve .wmg-list {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(290px,100%),1fr));gap:7px;padding-top:8px}
#wmg-reserve .wmg-entry {padding:10px;border:1px solid #2c4d5e;border-radius:7px;background:#102533}
#wmg-reserve .wmg-entry[aria-current=true] {border-color:#7af5e6}
#wmg-reserve .wmg-entry[data-state=book] {border-color:#cfb275;background:#26251e}
#wmg-reserve .wmg-reason {margin:3px 0}
#wmg-settings a {color:#82f5ef;text-decoration:underline}
#wmg-settings .wmg-options {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:0 12px}
#wmg-settings .wmg-options label {display:flex;align-items:center;gap:8px;min-height:40px;cursor:pointer;color:#deeff8}
#wmg-settings input[type=checkbox] {position:static;appearance:auto;display:block;width:18px;height:18px;margin:0;accent-color:#6be4df;opacity:1}
#wmg-settings .wmg-policy {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(178px,100%),1fr));gap:8px 16px;margin:10px 0 14px}
#wmg-settings .wmg-policy dt,#wmg-settings .wmg-policy dd {display:block;float:none;font:12px/1.45 system-ui;color:#c0d5e4;margin:0;padding:0;width:auto}
#wmg-settings .wmg-policy dt {font-weight:700;color:#effaff}
#wmg-settings .wmg-auth {margin:12px 0 0;border-top:1px solid #365060;padding:12px 0 4px}
#wmg-settings .wmg-input {flex:1 1 210px;min-width:0}
#wmg-settings .wmg-feedback {color:#b5ebe7;margin:9px 0}
#wmg-settings .wmg-accent {background:#81ede2;color:#06232a}
.rewards-list>li>.wmg-badge {display:block;position:absolute;top:3px;left:3px;z-index:4;pointer-events:none;
  font:700 10px/1.25 system-ui;box-sizing:border-box;max-width:calc(100% - 6px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
  padding:2px 5px;border-radius:4px;background:#0c2930f5;color:#8effe6;text-shadow:none;border:1px solid #448980}
.rewards-list>li>.wmg-badge[data-state=lock] {background:#321f13f5;color:#ffdb9a;border-color:#905e2d}
.rewards-list>li>.wmg-badge[data-state=book] {background:#f9d787;color:#1e2013;border-color:#ffeda7}
.rewards-list>li:has(.act-wrap .actions .yes:focus)>.wmg-badge {display:none}
[data-wmg-lock] {cursor:not-allowed!important;opacity:.82!important;filter:grayscale(80%);outline:1px solid #f2aa5e!important;outline-offset:1px}
@media(max-width:600px) {
  #wmg-reserve,#wmg-settings {padding:10px}
  :is(#wmg-reserve,#wmg-settings) button {min-height:42px}
  #wmg-reserve .wmg-brand {font-size:14px}
  #wmg-reserve .wmg-metrics>div {padding-left:8px}
  #wmg-reserve .wmg-metrics span {font-size:11px}
  #wmg-reserve .wmg-metrics strong {font-size:19px}
  #wmg-reserve .wmg-line>.wmg-muted {order:3;width:100%}
  #wmg-reserve .wmg-actions {flex:1 1 100%}
  #wmg-reserve .wmg-actions button {flex:1}
  #wmg-settings .wmg-input {flex-basis:100%}
  #wmg-settings .wmg-left button {flex:auto}
  #wmg-settings .wmg-policy {grid-template-columns:1fr}
  #wmg-reserve .wmg-line :is(.wmg-link,.wmg-details) {min-height:40px}
}`;
            (doc.head || doc.documentElement).append(css);
            ui = {bar,css,values,fill,note,launch,refresh,line,api,details,list,...opts};
            deck = createDeckClient(ID,MyDebug,()=>deckPanel(ui.panel,shown=>{
                if (shown) return;
                ui.clearInput(); ui.panel.hidden=true;
                if (!ui.bar.contains(ui.panel)) ui.bar.append(ui.panel);
            }),null,accessLabel);
            inform();
        }
        function accessLabel() {
            return !apiKey ? "missing" : !access ? "configured" :
                !access.prices || !access.ammo || faults.size ? "partial" : keySaved ? "ready" : "session";
        }
        function inform() {
            if (!ui || !live()) return;
            const problem = Array.from(faults,([k,msg])=>(k==="ammo"?"Ammo":"Prices")+" · "+msg);
            for (const [name,cb] of Object.entries(ui.checks)) {
                cb.checked = prefs[name]; cb.disabled = !ready;
            }
            ui.test.disabled = ui.save.disabled = !ready || authBusy;
            ui.clear.disabled = ui.clearRanges.disabled = !ready;
            ui.api.hidden = !!apiKey && !problem.length && !!access;
            put(ui.api,apiKey ? "Check API" : "Add API key");
            put(ui.storage,storeNote || storage+" · "+fmt(mods.size)+" local ranges");
            put(ui.feedback,[(apiKey && access ? (keySaved?"Key saved.":"Session key.") : ""),
                status || "Optional. Use your own key for these estimates.",...problem].filter(Boolean).join(" "));
            const labels = [];
            if (prefs.values && prices.at) labels.push("Prices "+timestamp(prices.at));
            if (prefs.ammo && ammo.at) labels.push("Ammo "+timestamp(ammo.at));
            const summary = running.size || authBusy ? "Checking Torn…" : problem.length ? "Check API settings · last data marked" :
                labels.join(" · ") || (apiKey ? (access?"No matching data":"Check API settings") : "Optional prices and ammo");
            put(ui.line,summary);
            const label = accessLabel();
            if (label !== lastAccess) { lastAccess = label; deck?.refresh(); }
        }

        let lastTotal = null, lastList = "", lastAccess = "";
        function show(rows,total,unmapped) {
            put(ui.storage,storeNote || storage+" · "+fmt(mods.size)+" local ranges");
            const funding = total == null ? 0 : Math.min(1,total/FLOOR);
            const stats = [total, FLOOR,total == null ? null : Math.max(0,total-FLOOR)];
            stats.forEach((v,i)=>put(ui.values[i],fmt(v)));
            ui.fill.style.width = (funding*100)+"%";
            const books = rows.filter(r=>r.result.book);
            const message = pending != null ? "Purchase pending. Reload Missions if the balance does not update." :
                total == null ? "Balance unavailable. Recognized purchases are locked." :
                !rows.length ? "Waiting for reward cards." :
                unmapped ? "Some purchase controls were not recognized. Check Torn before spending." :
                rows.some(r=>r.mismatch || !r.offer.cost || r.offer.conflict) ? "Unverified offers are locked. Check the reward details." :
                total < FLOOR ? fmt(FLOOR-total)+" credits to rebuild the reserve. Only affordable books can use it." :
                "Reserve funded. Books can use all "+fmt(total)+" credits.";
            put(ui.note,(books.length?"Book available · ":"")+message);
            ui.note.dataset.state = (pending!=null || total==null || unmapped || total<FLOOR)?"warn":"ok";
            ui.details.disabled = !rows.length;
            const current = new Set();
            const view = [];
            for (const r of rows) {
                const {card,offer:o,result:v} = r;
                const [caption,detail] = features(o,v);
                const state = !v.ok ? "lock" : v.book ? "book" : "ok";
                const badgeText = (v.ok ? (v.book ? "★ " : "") : "🔒 ") + (r.mismatch ? "Check" : caption);
                const desc = (o.name || "Unresolved reward") + (o.quantity>1 ? " ×"+fmt(o.quantity) : "");
                if (prefs.badges) {
                    current.add(card);
                    let badge = badges.get(card);
                    if (!badge) {
                        badge = make("span","wmg-badge"); badge.setAttribute("data-wmg",""); badges.set(card,badge);
                    }
                    put(badge,badgeText);
                    if (badge.dataset.state!==state) badge.dataset.state=state;
                    if (badge.parentNode!==card) card.append(badge);
                }
                view.push([desc,fmt(o.cost)+" cr",state,v.reason,detail,o.special,card===selected]);
            }
            for (const [card,b] of badges) if (!current.has(card)) { b.remove(); badges.delete(card); }
            const key = JSON.stringify(view);
            if (lastList !== key) {
                lastList = key;
                const frag = doc.createDocumentFragment();
                for (const [name,cost,state,reason,detail,special,highlight] of view) {
                    const entry = make("div","wmg-entry");
                    entry.dataset.state = state;
                    if (highlight) entry.setAttribute("aria-current","true");
                    const top = make("div","wmg-line");
                    top.append(make("strong","",(special?"★ ":"")+name),make("b","",cost));
                    entry.append(top,make("div","wmg-reason",reason));
                    if (detail) entry.append(make("div","wmg-muted",detail));
                    frag.append(entry);
                }
                ui.list.replaceChildren(frag);
            }
            const counts = [rows.length, rows.filter(x=>!x.result.ok).length,books.length,unmapped,total!=null];
            if (lastReport!==String(counts)) {
                lastReport=String(counts);
                MyDebug.log({event:"Reward check",cards:counts[0],locked:counts[1],books:counts[2],unmapped,balanceKnown:counts[4]});
            }
        }
        function schedule() {
            if (queued || !visible()) return false;
            queued = true;
            queueMicrotask(() => {
                queued = false;
                if (!live()) { navigate(); return; }
                if (!visible()) return;
                try { scan(); } catch {
                    MyDebug.log({event:"Shop layout changed"},"ERROR");
                    if (ui) put(ui.note,"Shop layout changed. Verify your balance before spending.");
                }
            });
            return true;
        }
        const scoped = new MutationObserver(records=>{
            if (!live()) { navigate(); return; }
            if (!visible()) return;
            for (const rec of records) {
                const n = rec.target.nodeType===1 ? rec.target : rec.target.parentElement;
                if (!n || n.closest("[data-wmg],#wmg-reserve,#wmg-settings,.short-time,.time")) continue;
                if (rec.type==="childList" && !rec.removedNodes.length && rec.addedNodes.length &&
                    [...rec.addedNodes].every(x=>x.nodeType===1 && x.hasAttribute("data-wmg"))) continue;
                if (rec.type==="attributes" && rec.attributeName==="class" && !n.matches("li,ul,button,a,.total-mission-points,.actions")) continue;
                schedule(); break;
            }
        });
        const structure = new MutationObserver(records=>{
            if (!live()) { navigate(); return; }
            if (!visible()) return;
            if (root && (!root.isConnected || !ui?.bar.isConnected || !ui?.css.isConnected)) { schedule(); return; }
            if (root?.id==="viewMissionsRewardsContainer" && balanceNode?.isConnected && root.contains(balanceNode)) return;
            for (const rec of records) {
                if (rec.target.nodeType === 1 && rec.target.closest("#wmg-reserve,#wmg-settings,#wdc-host")) continue;
                if ([...rec.addedNodes,...rec.removedNodes].some(n=>n.nodeType===1 &&
                    (n.matches(SCOPE+",.rewards-list,"+BALANCE) || n.querySelector(SCOPE+",.rewards-list,"+BALANCE)))) {
                    schedule(); break;
                }
            }
        });
        function attach(zone) {
            if (root !== zone) {
                scoped.disconnect(); root=zone;
                for (const node of [...locks.keys()]) if (!zone?.contains(node)) release(node);
                if (!zone) {
                    ui?.bar.remove(); offers=[]; badges.forEach(b=>b.remove()); badges.clear();
                    return;
                }
                const opts = {subtree:true,characterData:true,childList:true,attributes:true,
                    attributeFilter:["data-ammo-info","class","disabled","aria-disabled","href","aria-label","data-action"]};
                scoped.observe(zone,opts);
                if (!zone.querySelector(BALANCE)) for (const n of doc.querySelectorAll(BALANCE)) scoped.observe(n,opts);
            }
            if (!zone || !doc.body) return;
            if (!ui) makeUI();
            const home = zone.matches(SCOPE+",.rewards-wrap") ? zone : zone.querySelector(".rewards-list") || zone;
            if (home.parentElement && (!ui.bar.isConnected || ui.bar.parentElement!==home.parentElement)) home.before(ui.bar);
            if (!ui.css.isConnected) (doc.head || doc.documentElement).append(ui.css);
        }
        function scan() {
            const zone = doc.getElementById("viewMissionsRewardsContainer") ||
                doc.querySelector(".rewards-list")?.closest(".rewards-wrap") || doc.querySelector(".rewards-list")?.parentElement || null;
            attach(zone);
            balanceNode = zone?.querySelector(BALANCE);
            if (!zone || !doc.body || !ui) return;
            if (access && !ownerOk(access)) { clearPrivate(); status="Player changed. Use the matching key."; inform(); }
            const total = balance(zone);
            if (total!=null) {
                if (pending!==null && total<=pending) pending = null;
                lastTotal = total;
            }
            const cards = [...zone.querySelectorAll(CARD)];
            const activeCard = cards.find(c=>c.matches(".act,[aria-selected=true]"));
            selected = activeCard || (cards.includes(selected) ? selected : null);
            const guarded = new Set(), mapped = new Map();
            offers = cards.map(card=>{
                const offer = parseOffer(card), mismatch = inconsistent(card,offer);
                const row = {card,offer,mismatch,result:rate(offer,total,mismatch),controls:0};
                mapped.set(card,row);
                return row;
            });
            for (const n of zone.querySelectorAll(BUY)) {
                const stage = action(n);
                if (!stage) continue;
                const row = mapped.get(n.closest(CARD));
                if (row && stage==="buy") row.controls++;
                if (!row || !row.result.ok) {
                    guarded.add(n);
                    secure(n,row?.result.reason || "Waiting for an identified reward.");
                }
            }
            for (const n of [...locks.keys()]) if (!guarded.has(n)) release(n);
            learn(offers);
            show(offers,total,offers.filter(x=>!x.controls).length);
            refreshData();
        }
        function init() {
            if (!live()) return;
            structure.observe(doc,{subtree:true,childList:true});
            connectPeers();
            schedule();
            void restore();
            MyDebug.log({event:"Mission guard started",version:VERSION});
        }
        listen(doc,"visibilitychange",()=>{ if (visible()) schedule(); });
        listen(window,"focus",()=>{if (visible()) schedule();});
        listen(doc,"click",e=>{
            const tap = inside(e);
            if (!tap?.card || !ui || tap.el.closest(".act-wrap,button,a")) return;
            selected=tap.card; ui.list.hidden = false;
            ui.details.setAttribute("aria-expanded","true"); put(ui.details,"Hide details");
            schedule();
        });
        if (doc.body) init(); else listen(doc,"DOMContentLoaded",init,{once:true});
        return {open:showSettings,redraw:schedule,stop(){
            events.abort(); scoped.disconnect(); structure.disconnect(); channel?.close();
            clearPrivate();
            for (const n of [...locks.keys()]) release(n);
            badges.forEach(b=>b.remove()); badges.clear();
            deck?.destroy(); ui?.panel.remove(); ui?.bar.remove(); ui?.css.remove();
            MyDebug.destroy();
        }};
    }

/* W00kie Command Deck client 1.0.0 | BSD-3-Clause | ShavedW00kie
 * An owner offers its existing settings element on the current route.
 * Events have no payload. No settings, authentication or network operations via events. */
function createDeckClient(id, debug, provide, after, describe) {
    "use strict";
    if(!/^[a-z][a-z0-9-]{0,23}$/.test(id))throw TypeError('Invalid Deck client ID');
    const doc = document, marker = doc.createElement("span");
    const findHub = () => doc.getElementById("wdc-host");
    marker.hidden = true;
    marker.dataset.wdcClient = id;
    marker.dataset.wdcProtocol = "1";
    let node, origin, restore, host, claimed = false, ownDebug, opened = false, busy = false;
    const send = name => marker.dispatchEvent(new Event("wdc:" + name, {bubbles:true}));
    function release() {
        if (!node) return;
        const old = node;
        node = null;
        try {
            delete old.dataset.wdcPanel;
            if (origin?.parentNode?.isConnected) origin.replaceWith(old);
            else if (!old.isConnected || old.closest("#wdc-host")) doc.body.append(old);
            origin?.remove();
            restore?.();
        } finally {
            origin = restore = null;
            ownDebug?.remove();
            ownDebug = null;
            delete marker.dataset.wdcMounted;
            opened = false;
        }
    }
    function attach() {
        if (busy) return;
        const hub = findHub();
        const slot = hub?.querySelector('[data-wdc-slot="' + id + '"]');
        const valid = hub?.dataset.wdcHub === "1" && hub.parentNode === doc.body && marker.isConnected &&
            marker.dataset.wdcProtocol==='1' && !!hub.querySelector('[data-wdc-owner-tools]');
        if (!valid || !slot || node && !slot.contains(node)) release();
        if (claimed !== valid || host !== hub) {
            host = hub; claimed = !!valid;
            marker.toggleAttribute('data-wdc-joined', claimed);
            after?.(claimed);
        }
        if (!valid || !slot || node) return;
        busy = true;
        try {
            const item = provide();
            if (!item || !item.panel || item.panel.ownerDocument !== doc || item.panel.contains(hub)) return;
            node = item.panel;
            restore = item.restore;
            if (node.parentNode) {
                origin = doc.createComment('Settings return point');
                node.before(origin);
            }
            node.dataset.wdcPanel = id;
            slot.append(node);
            item.show?.();
            const bar = hub.querySelector('[data-wdc-owner-tools]');
            if (bar) {
                ownDebug = deckDebugControls(debug);
                bar.append(ownDebug);
            }
            marker.dataset.wdcMounted = '1';
            opened = true;
        } catch (_) {
            release();
            debug.log({event:'Settings mount failed'},'WARN');
        } finally { busy = false; }
    }
    function publish() {
        if (!doc.body) return;
        if (!marker.isConnected) doc.body.append(marker);
        if (describe) {
            let state;
            try { state = describe(); } catch (_) {}
            if (['session','configured','missing','partial','ready','paused','external'].includes(state) && marker.dataset.wdcAccess !== state)
                marker.dataset.wdcAccess = state;
        }
        attach();
        send("ready");
    }
    function select() {
        if (busy || !findHub() || !marker.isConnected) return false;
        send('select');
        return !!node && opened && node.isConnected;
    }
    function close() { if (!node || busy) return false; send('close'); return !node; }
    const observer = new MutationObserver(records=>{
        if (!marker.isConnected || host !== findHub() || (node && !node.isConnected)) publish();
    });
    function start(){
        if (!doc.body) return;
        if (doc.querySelector('[data-wdc-client="'+id+'"]')) return;
        marker.addEventListener('wdc:layout', attach);
        marker.addEventListener('wdc:query', publish);
        observer.observe(doc.body,{childList:true});
        publish();
    }
    function destroy(){
        doc.removeEventListener('DOMContentLoaded',start);
        observer.disconnect();
        release();
        marker.removeEventListener('wdc:layout',attach);
        marker.removeEventListener('wdc:query',publish);
        marker.remove();
        doc.dispatchEvent(new Event('wdc:removed'));
    }
    if(doc.body) start(); else doc.addEventListener('DOMContentLoaded',start,{once:true});
    return {select,close,refresh:publish,destroy,get active(){return claimed},get mounted(){return !!node}};
}
function deckDebugControls(debug) {
    const group=document.createElement('span');
    group.className='wdc-diag';
    function action(label,call){
        const b=document.createElement('button');
        b.type='button';
        b.textContent=label;
        b.addEventListener('click',function(event){
            if(event.isTrusted) call.call(this);
        });
        group.append(b);
        return b;
    }
    action('View logs',()=>debug.toggleView());
    action('📋 Copy Logs to Clipboard',function(){ void debug.copy(this); });
    return group;
}
function deckPanel(panel, extra) {
    if(!panel) return null;
    const before = [panel.hidden,panel.getAttribute("aria-hidden"),panel.classList.contains('open'),panel.open];
    return {panel,show(){
        panel.hidden=false;
        panel.removeAttribute("aria-hidden");
        if(panel.tagName==='DETAILS')panel.open=true;
        panel.classList.add('open');
        extra?.(true);
    },restore(){
        panel.hidden=before[0];
        if(before[1]!==null)panel.setAttribute('aria-hidden',before[1]);
        if(panel.tagName==='DETAILS')panel.open=before[3];
        panel.classList.toggle('open',before[2]);
        extra?.(false);
    }};
}


// Donation UI Module 1.4, inline in-game option. Real-money control omitted pending permission.
function deckSupport(owner) {
    const tornUserId='2954173';
const tipLink =
    document.createElement("a");

tipLink.href =
    "https://www.torn.com/item.php";

tipLink.target =
    "_blank";

tipLink.rel =
    "noopener noreferrer";

tipLink.className =
    "tw-support-btn tw-torn-tip";

tipLink.title =
    `Opens Items - search "Xanax", ` +
    `tap Send, enter ThaWookie ` +
    `[${tornUserId}]`;

tipLink.setAttribute(
    "aria-label",
    `Send a Xanax tip to ThaWookie ` +
    `[${tornUserId}]`
);

tipLink.textContent =
    "💊 Send a Xanax Tip";
    tipLink.classList.add('wd-tip');
    tipLink.dataset.wdSupport=owner;
    tipLink.style.cssText='display:inline-flex;align-items:center;min-height:36px;color:#a4f1f2;background:#12303a;border:1px solid #366675;border-radius:7px;padding:5px 10px;font:600 13px system-ui;text-decoration:none';
    return tipLink;
}


/**
 * File: userscript-debugger-module.js
 * Version: 1.0.5
 * Module ID: userscript-debugger-module
 * 2026-12-12: preserve named counters, filter private fields before clipping,
 * stop on focus loss or detach, batch watch paints and isolate debugger UI.
 * In-memory only. No network, storage, interception or independent matches.
 * Send reviewed event names, numeric counts/statuses and route templates only.
 * Never supply page text, raw responses, secrets, proxies or personal data.
 * Filters cannot identify arbitrary prose or private application identifiers.
 * Structural selectors are best effort. Review reports before sharing.
 * Limits below count UTF-16 units. Copy includes all retained entries.
 * Sample up to 8 changes per delivery, retain 40. Re-pick after replacement.
 * Host owns settings, donations and teardown. If GM_info.script.name is
 * unavailable use the literal host name. Bind once per mounted settings row.
 * Keep the toggle and Copy Logs to Clipboard beside the support controls.
 * Frozen API. log(message, level="INFO"), info/warn/error(message), clear(),
 * stopInspection() and destroy() return undefined. toggleView() returns
 * visibility. inspect(), inspectElement(node) and watchElement(node=selection)
 * return success booleans. getInspectionReport() returns plain text.
 * copy(button=null) and copyInspection(button=null) resolve to booleans.
 * Only use inspection on the page the user opened and is actively viewing.
 * Blur ends selection. Stop watch retains only selection lifecycle tracking.
 * Clipboard fallback briefly creates a read-only textarea in the page.
 * Reserved count labels are literal only as keys. Other ambiguous credential-
 * shaped names get distinct masked labels. No raw headers or stack traces.
 * Advanced Modular Userscript Debugger with optional DOM Inspector
 * Author: ShavedW00kie (Torn: ThaWookie [2954173] )
 * Namespace: https://github.com/ShavedW00kie/
 * Target: Embedded inside a Torn.com userscript IIFE (desktop and TornPDA).
 * License: BSD-3-Clause
 *
 * Copyright (c) 2026 ShavedW00kie
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 * 1. Redistributions of source code must retain the above copyright notice,
 *    this list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 * 3. Neither the name of the copyright holder nor the names of its contributors
 *    may be used to endorse or promote products derived from this software
 *    without specific prior written permission.
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
 * AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
 * IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
 * ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE
 * LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
 * CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
 * SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
 * INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
 * CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
 * ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
 * POSSIBILITY OF SUCH DAMAGE.
 *
 * Integration inside the host userscript's IIFE, AFTER this function definition:
 *   const MyDebug = initializeModularDebugger(GM_info.script.name);
 *   MyDebug.log("Ready");
 *   bugButton.addEventListener("click", () => MyDebug.toggleView());
 *   copyButton.addEventListener("click", function () { void MyDebug.copy(this); });
 *   // Optional: MyDebug.inspect(), MyDebug.inspectElement(element),
 *   // MyDebug.watchElement(element), MyDebug.stopInspection(), MyDebug.destroy().
 *
 * This file is a source module, not an independently installable userscript.
 * The host userscript supplies its own ==UserScript== metadata and IIFE.
 */
function initializeModularDebugger(scriptNamespace) {
    "use strict";
    if (scriptNamespace === undefined) scriptNamespace = "App";


    const randomId = (() => {
        try {
            if (typeof crypto !== "undefined" && crypto.randomUUID) {
                return crypto.randomUUID().replace(/-/g, "");
            }
        } catch (_) { /* WebView fallback. */ }
        return Math.random().toString(36).slice(2) + Date.now().toString(36);
    })();
    const id = `tw-debug-${randomId}`;
    const LIMITS = Object.freeze({
        buffer: (10 * 1024 * 1024) - (900 * 1024),
        entry: 64 * 1024,
        renderEntries: 180,
        renderChars: 128 * 1024,
        report: 15000,
        html: 6000,
        parents: 6,
        children: 12,
        nodes: 65,
        mutations: 40
    });
    const state = {
        logs: [], head: 0, length: 0, destroyed: false, 
        controls: new Map(), frames: new Set(), statuses: new Map(), resizeObserver: null,
        root: null, logArea: null, inspector: null, inspectorText: null,
        style: null, statusBar: null, highlight: null,
        panelMode: "logs", selected: null, picking: false,
        watching: false, changeLog: [],
        observer: null, parentObserver: null, uiObserver: null,
        observedBody: null, renderPending: false,
        pendingMutations: 0, mutationLogPending: false,
        viewportListeners: false, highlightPending: false
    };
    const SENSITIVE = /(?:key$|headers?|payload|postdata|requestbody|response(?!Status|Time|Code|Count)|body$|private|^form|formData|value$|^text$|pageText|innerText|textContent|html|stack|url|href|query|^data$|api[_-]?key|apikey|token|auth|authorization|cookie|secret|passwd|password|csrf|session|bearer|credential|client[_-]?secret|refresh[_-]?token|access[_-]?token)/i;
    const SAFE_ATTRIBUTES = new Set([
        "id", "class", "role", "type", "aria-expanded",
        "aria-hidden", "data-testid", "data-test", "data-role", "data-state"
    ]);

    /* ---------- Redacted, bounded logging ---------- */
    const counters = new Set(["outsideContainer", "comparisonErrors"]);
    const namespace = typeof scriptNamespace === "string" ? redact(scriptNamespace) : "App";
    function redact(value) {
        const text = String(value);
        // Drop whole credential-bearing lines, including multi-cookie tails.
        // Match each assignment name once even on long repeated input.
        const clean = /[:=]|\b(?:bearer|basic|apikey)\s/i.test(text) ?
            text.split(/\r?\n/).map(line => {
                if (/\b(?:bearer|basic|apikey)\s/i.test(line)) return "[REDACTED]";
                const assignment = /(?:^|[^\w-])([\w-]+)["']?\s*[:=]/g;
                let match;
                while ((match = assignment.exec(line))) {
                    if (SENSITIVE.test(match[1])) return "[REDACTED]";
                    assignment.lastIndex--; // Reuse the delimiter for chained assignments.
                }
                return line;
            }).join("\n") : text;
        return clean
            .replace(/(?:[a-z][\w+.-]{0,20}:\/\/|\/\/|(?:^|\s)\/[^\s?]*[?#]|\?\w+=|\b(?:data|javascript|mailto):)[^\s]*/gi, "[URL OMITTED]")
            .replace(/(^|[^A-Za-z0-9])[A-Za-z0-9]{16}(?![A-Za-z0-9])/g, "$1[POSSIBLE KEY REDACTED]");
    }
    function fieldName(result, key) {
        const base = counters.has(key) ? key : trim(redact(key), 160);
        let name = base;
        for (let i = 2; Object.prototype.hasOwnProperty.call(result, name); i++) name = base + "#" + i;
        return name;
    }

    // Does not call getters or toJSON. Proxies can still execute traps; never
    // deliberately pass hostile proxies to an in-process diagnostic function.
    function safeSerialize(value) {
        let remaining = 240;
        const path = new WeakSet();
        function visit(item, depth) {
            if (--remaining < 0) return "[Traversal limit]";
            if (typeof item === "string") return trim(redact(item), 8192);
            if (typeof item === "number" && /^\d{16}$/.test(String(item))) return "[POSSIBLE KEY REDACTED]";
            if (item === null || typeof item === "boolean" || typeof item === "number") return item;
            if (typeof item === "undefined") return "[undefined]";
            if (typeof item === "bigint" || typeof item === "symbol") return redact(item);
            if (typeof item === "function") return "[Function]";
            if (path.has(item)) return "[Circular]";
            if (depth >= 5) return "[Depth limit]";
            path.add(item);
            try {
                const result = Object.create(null);
                let count = 0;
                // Lazy stack formatting can invoke custom message/name getters.
                if (item instanceof Error) {
                    for (const key of ["name", "message"]) {
                        const d = Object.getOwnPropertyDescriptor(item, key);
                        result[key] = d && "value" in d ? visit(d.value, depth + 1) : "[Unavailable/accessor]";
                    }
                    result.stack = "[REDACTED]";
                }
                if (typeof Node === "function" && item instanceof Node) return "[DOM omitted]";
                // for-in permits early exit without allocating Object.keys for
                // every property. Reflection itself is not a hard time limit.
                for (const key in item) {
                    if (!Object.prototype.hasOwnProperty.call(item, key)) continue;
                    if (++count > 40 || remaining <= 0) { result["[Truncated]"] = true; break; }
                    const descriptor = Object.getOwnPropertyDescriptor(item, key);
                    if (item instanceof Error && ["name", "message", "stack"].includes(key)) continue;
                    result[fieldName(result, key)] = SENSITIVE.test(key) ? "[REDACTED]"
                        : descriptor && "value" in descriptor ? visit(descriptor.value, depth + 1) : "[Accessor omitted]";
                }
                return result;
            } catch (_) { return "[Unserializable]"; }
            finally { path.delete(item); }
        }
        try {
            if (typeof value === "string") return trim(redact(value), LIMITS.entry);
            return JSON.stringify(visit(value, 0));
        } catch (_) { return "[Unserializable]"; }
    }
    function scheduleFrame(callback) {
        if (state.destroyed) return;
        if (typeof requestAnimationFrame !== "function") { callback(); return; }
        const handle = requestAnimationFrame(() => {
            state.frames.delete(handle);
            if (!state.destroyed) callback();
        });
        state.frames.add(handle);
    }
    function trim(text, max) {
        text = String(text);
        return text.length > max ? `${text.slice(0, Math.max(0, max - 17))}[TRUNCATED]` : text;
    }
    function log(message, level = "INFO") {
        if (state.destroyed) return;
        const label = typeof level === "string" && /^(INFO|WARN|ERROR|DEBUG)$/i.test(level) ? level.toUpperCase() : "INFO";
        const timestamp = new Date().toISOString();
        const entry = trim(`[${timestamp}] [${label}] ${safeSerialize(message)}`, LIMITS.entry);
        const size = entry.length + 1;
        while (state.head < state.logs.length && state.length + size > LIMITS.buffer) {
            state.length -= state.logs[state.head].length + 1;
            state.logs[state.head++] = null; // Release pruned strings immediately.
        }
        if (state.head > 2048) { state.logs = state.logs.slice(state.head); state.head = 0; }
        state.logs.push(entry);
        state.length += size;
        queueRender();
    }
    const info = message => log(message, "INFO");
    const warn = message => log(message, "WARN");
    const error = message => log(message, "ERROR");
    function clear() {
        state.logs.length = 0;
        state.head = 0;
        state.length = 0;
        renderLogs();
    }
    function queueRender() {
        if (!state.logArea || !state.root || state.root.hidden || state.panelMode !== "logs") return;
        if (state.renderPending) return;
        state.renderPending = true;
        scheduleFrame(() => { state.renderPending = false; renderLogs(); });
    }
    function renderLogs() {
        if (state.destroyed || !state.root || state.root.hidden || !state.logArea || !state.logArea.isConnected || state.panelMode !== "logs") return;
        const subset = [];
        let chars = 0;
        for (let i = state.logs.length - 1; i >= state.head && subset.length < LIMITS.renderEntries; i--) {
            if (chars + state.logs[i].length + 1 > LIMITS.renderChars) break;
            subset.unshift(state.logs[i]); chars += state.logs[i].length + 1;
        }
        const skipped = state.logs.length - state.head - subset.length;
        state.logArea.textContent = (skipped ? `[${skipped} earlier entries retained for copying]\n` : "") + subset.join("\n");
        state.logArea.scrollTop = state.logArea.scrollHeight;
    }

    /* ---------- Clipboard (Tampermonkey, TornPDA, browser) ---------- */
    function copyFallback(text) {
        if (!document.body) return false;
        const input = document.createElement("textarea");
        const previousFocus = document.activeElement;
        const selection = typeof window.getSelection === "function" ? window.getSelection() : null;
        const ranges = [];
        if (selection) for (let i = 0; i < selection.rangeCount; i++) ranges.push(selection.getRangeAt(i).cloneRange());
        let caret = null;
        try { if (previousFocus && typeof previousFocus.selectionStart === "number") caret = [previousFocus.selectionStart, previousFocus.selectionEnd, previousFocus.selectionDirection]; } catch (_) {}
        markUI(input);
        input.value = text;
        input.readOnly = true;
        input.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;z-index:-1";
        try {
            document.body.appendChild(input);
            input.focus();
            input.select();
            input.setSelectionRange(0, text.length);
            return Boolean(document.execCommand("copy"));
        } catch (_) { return false; }
        finally {
            input.remove();
            try { if (previousFocus && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
                if (caret) previousFocus.setSelectionRange(...caret);
                else if (selection) { selection.removeAllRanges(); ranges.forEach(range => selection.addRange(range)); } } catch (_) { /* Non-focusable element. */ }
        }
    }
    async function writeClipboard(text) {
        try {
            if (typeof GM_setClipboard === "function") {
                if (await Promise.resolve(GM_setClipboard(text, "text")) !== false) return true;
            }
        } catch (_) { /* Try modern manager. */ }
        try {
            if (typeof GM !== "undefined" && typeof GM.setClipboard === "function") {
                if (await GM.setClipboard(text, "text") !== false) return true;
            }
        } catch (_) { /* Try browser APIs. */ }
        try {
            if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
                return true;
            }
        } catch (_) { /* Restricted WebView. */ }
        return copyFallback(text);
    }
    function showCopyResult(button, result) {
        if (state.destroyed || !button || !button.isConnected) return;
        let saved = state.statuses.get(button);
        if (saved) clearTimeout(saved.timer);
        else saved = { nodes: Array.from(button.childNodes), timer: null };
        button.textContent = result;
        // This timer is only UI feedback, never element discovery or polling.
        saved.timer = setTimeout(() => {
            button.replaceChildren(...saved.nodes);
            state.statuses.delete(button);
        }, 1300);
        state.statuses.set(button, saved);
    }
    async function copy(button = null) {
        if (!active()) return false;
        const text = state.logs.slice(state.head).join("\n");
        if (!text) { showCopyResult(button, "Empty"); return false; }
        const success = await writeClipboard(text);
        showCopyResult(button, success ? "Copied!" : "Failed");
        if (!success) warn("Clipboard unavailable. Open debugger to select and copy manually.");
        return success;
    }

    /* ---------- Safe DOM descriptions ---------- */
    function isElement(node) { return Boolean(node && node.nodeType === 1 && node.tagName); }
    function tag(node) { return isElement(node) ? redact(node.tagName.toLowerCase()) : "(none)"; }
    function safeToken(name) {
        return /^[\w-]+$/.test(name) && !SENSITIVE.test(name) && redact(name) === name;
    }
    function firstChildren(element) {
        const list = [];
        for (let child = element.firstElementChild; child && list.length < LIMITS.children; child = child.nextElementSibling) {
            if (!isOurUI(child)) list.push(child);
        }
        return list;
    }
    function describe(node) {
        if (!isElement(node) || isOurUI(node)) return "(none)";
        let text = tag(node);
        const nodeId = node.getAttribute("id");
        if (nodeId && safeToken(nodeId)) text += `#${trim(redact(nodeId), 50)}`;
        const classes = Array.from(node.classList || []).filter(name => safeToken(name)).slice(0, 3);
        if (classes.length) text += "." + classes.map(name => trim(redact(name), 48)).join(".");
        return trim(text, 180);
    }
    function selectorSegment(node) {
        if (!isElement(node)) return "";
        const nodeId = node.getAttribute("id");
        if (nodeId && /^[A-Za-z_][\w-]{0,60}$/.test(nodeId) && safeToken(nodeId)) {
            return `#${nodeId}`;
        }
        let part = tag(node);
        const classNames = Array.from(node.classList || [])
            .filter(name => /^[A-Za-z_][\w-]{0,45}$/.test(name) && safeToken(name))
            .slice(0, 2);
        part += classNames.map(name => `.${name}`).join("");
        if (node.parentElement) {
            const same = Array.from(node.parentElement.children).filter(sibling => sibling.tagName === node.tagName);
            if (same.length > 1) part += `:nth-of-type(${same.indexOf(node) + 1})`;
        }
        return part;
    }
    function makeSelector(element) {
        const segments = [];
        let current = element;
        for (let step = 0; step < LIMITS.parents && isElement(current); step++) {
            const segment = selectorSegment(current);
            segments.unshift(segment);
            if (segment.startsWith("#")) break;
            current = current.parentElement;
        }
        const selector = segments.join(" > ");
        if (selector.length > 500) return "(selector exceeds safe length)";
        if (redact(selector) !== selector) return "(selector omitted: possible credential)";
        return selector;
    }
    function safeAttributeText(element) {
        const result = [];
        if (!isElement(element)) return "";
        for (const attr of Array.from(element.attributes || [])) {
            if (!SAFE_ATTRIBUTES.has(attr.name) || SENSITIVE.test(attr.name)) continue;
            if (!attr.value.split(/\s+/).every(safeToken)) continue;
            if (attr.name !== "class" && /\s/.test(attr.value)) continue;
            result.push(`${attr.name}="${escapeHTML(trim(redact(attr.value), 90))}"`);
            if (result.length >= 8) break;
        }
        return result.length ? ` ${result.join(" ")}` : "";
    }
    function escapeHTML(value) {
        return String(value).replace(/[&<>"']/g, character => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
        })[character]);
    }
    function structuralHTML(element) {
        let budget = LIMITS.nodes;
        const skip = /^(script|style|noscript|template|iframe|object|embed)$/i;
        function recurse(node, depth) {
            if (!isElement(node) || budget-- <= 0) return "";
            const name = tag(node);
            const open = `<${name}${safeAttributeText(node)}>`;
            if (skip.test(name)) return `${open}[contents omitted]</${name}>`;
            if (depth >= 2) return `${open}[descendants omitted]</${name}>`;
            const kids = firstChildren(node);
            const nested = kids.map(child => recurse(child, depth + 1)).join("\n");
            const note = node.children.length > LIMITS.children ? "\n[additional children omitted]" : "";
            return `${open}${nested ? `\n${nested}${note}\n` : "[text omitted]"}</${name}>`;
        }
        return trim(recurse(element, 0), LIMITS.html);
    }
    function reactRootHint(element) {
        let node = element;
        for (let i = 0; i < LIMITS.parents && isElement(node); i++, node = node.parentElement) {
            const candidateId = node.getAttribute("id") || "";
            if (/^(?:react-root|root|__next)$/i.test(candidateId) || node.hasAttribute("data-reactroot")) {
                return `${describe(node)} (heuristic only)`;
            }
        }
        return "Not detected (does not rule out React)";
    }
    function getInspectionReport() {
        const element = state.selected;
        if (!active() || !isElement(element) || !element.isConnected) return "No element selected.";
        const ancestors = [];
        let ancestor = element.parentElement;
        for (let i = 0; i < LIMITS.parents && isElement(ancestor); i++, ancestor = ancestor.parentElement) {
            ancestors.push(`  ${i + 1}. ${describe(ancestor)}`);
        }
        const children = firstChildren(element)
            .map((child, index) => `  ${index + 1}. ${describe(child)}`);
        const page = typeof location !== "undefined" && location.hostname === "www.torn.com"
            ? "www.torn.com" : "(origin omitted)";
        return trim([
            `DOM INSPECTION | ${redact(namespace)}`,
            `Time: ${new Date().toISOString()}`,
            `Page (path and query omitted): ${redact(page)}`,
            `Selected: ${describe(element)}`,
            `Connected: ${element.isConnected}`,
            `Selector (best effort): ${makeSelector(element)}`,
            `React container hint: ${reactRootHint(element)}`,
            `Parent chain:\n${ancestors.join("\n") || "  (none)"}`,
            `Immediate children (${element.children.length}):\n${children.join("\n") || "  (none)"}`,
            `Sibling context: previous=${describe(element.previousElementSibling)}, next=${describe(element.nextElementSibling)}`,
            `Structural preview (text nodes, form values, URLs and scripts omitted; review attributes before sharing):\n${structuralHTML(element)}`,
            `Recent observed mutations (${state.changeLog.length}):\n${state.changeLog.join("\n") || "  (none)"}`
        ].join("\n\n"), LIMITS.report);
    }

    /* ---------- On-demand DOM selection and mutation watch ---------- */
    function active() {
        return !state.destroyed && typeof document !== "undefined" && !document.hidden &&
            (typeof document.hasFocus !== "function" || document.hasFocus());
    }
    function markUI(node) { node.setAttribute("data-tw-debug-ui", ""); }
    function isOurUI(node) {
        return Boolean(isElement(node) && ((node.closest && node.closest("[data-tw-debug-ui]")) ||
            (state.root && state.root.contains(node)) || node === state.highlight));
    }
    function leavePage() {
        if (state.selected || state.picking || state.panelMode === "inspect") stopInspection();
    }
    function onVisibility() { if (!active()) leavePage(); }
    function ensureHighlight() {
        if (state.destroyed || !state.selected || !state.root || state.root.hidden || state.panelMode !== "inspect") return null;
        if (state.highlight && state.highlight.isConnected) return state.highlight;
        if (!document.body) return null;
        const node = document.createElement("div");
        markUI(node);
        node.setAttribute("aria-hidden", "true");
        node.style.cssText = "position:fixed;pointer-events:none;z-index:2147483646;border:2px solid #00dbff;box-shadow:0 0 0 1px #001e28;box-sizing:border-box;display:none";
        document.body.appendChild(node);
        state.highlight = node;
        return node;
    }
    function updateHighlight() {
        if (!active()) return;
        const marker = ensureHighlight();
        if (!marker) return;
        const node = state.selected;
        if (!isElement(node) || !node.isConnected || !state.root || state.root.hidden || state.panelMode !== "inspect") {
            marker.style.display = "none";
            return;
        }
        const rect = node.getBoundingClientRect();
        marker.style.display = "block";
        marker.style.top = `${rect.top}px`;
        marker.style.left = `${rect.left}px`;
        marker.style.width = `${rect.width}px`;
        marker.style.height = `${rect.height}px`;
    }
    function onViewportChanged() {
        if (state.destroyed || !state.selected || state.highlightPending || state.panelMode !== "inspect") return;
        state.highlightPending = true;
        scheduleFrame(() => {
            state.highlightPending = false;
            updateHighlight();
        });
    }
    function setViewportListeners(enable) {
        if (typeof window === "undefined" || enable === state.viewportListeners) return;
        state.viewportListeners = enable;
        const method = enable ? "addEventListener" : "removeEventListener";
        window[method]("blur", leavePage);
        window[method]("pagehide", leavePage);
        document[method]("visibilitychange", onVisibility);
        window[method]("scroll", onViewportChanged, true);
        window[method]("resize", onViewportChanged);
    }
    function removeHighlight() {
        if (state.highlight) { state.highlight.remove(); state.highlight = null; }
    }
    function updateInspector() {
        if (!state.inspectorText || !active() || state.panelMode !== "inspect") return;
        state.inspectorText.textContent = state.selected ? trim([
            `Selected: ${describe(state.selected)}`,
            `Parent: ${describe(state.selected.parentElement)}`,
            `Children: ${state.selected.children.length}`,
            `Selector: ${makeSelector(state.selected)}`,
            `Connected: ${state.selected.isConnected}`,
            `Watch: ${state.watching ? "ON" : "OFF"} | Changes: ${state.changeLog.length}`
        ].join("\n"), 1100) : "Tap Pick, then tap a Torn page element.\nNo page data is collected until inspection is used.";
        if (state.statusBar) state.statusBar.textContent = state.picking ? "PICK MODE: tap a page element or press Esc" : "Inspector idle";
        updateHighlight();
    }
    function suppressPickAction(event) {
        if (isOurUI(event.target)) return;
        event.stopImmediatePropagation();
        // Preserve the browser synthetic click needed for tap selection.
    }
    function onPickClick(event) {
        if (isOurUI(event.target)) return;
        // Capture before Torn/React click handlers so selecting a link does not navigate.
        event.preventDefault();
        event.stopImmediatePropagation();
        if (isElement(event.target)) inspectElement(event.target);
        stopPicker();
    }
    function onPickKey(event) {
        if (event.key === "Escape") {
            event.stopImmediatePropagation();
            event.preventDefault();
            stopPicker();
            updateInspector();
        }
    }
    function startPicker() {
        if (!active() || !state.root || !state.root.isConnected || state.root.hidden || state.picking) return;
        state.picking = true;
        document.addEventListener("click", onPickClick, true);
        ["pointerdown", "pointerup", "touchstart", "touchend", "mousedown", "mouseup"].forEach(type => document.addEventListener(type, suppressPickAction, { capture: true, passive: false }));
        document.addEventListener("keydown", onPickKey, true);
        updateInspector();
    }
    function stopPicker() {
        if (!state.picking) return;
        state.picking = false;
        document.removeEventListener("click", onPickClick, true);
        ["pointerdown", "pointerup", "touchstart", "touchend", "mousedown", "mouseup"].forEach(type => document.removeEventListener(type, suppressPickAction, true));
        document.removeEventListener("keydown", onPickKey, true);
        updateInspector();
    }
    function stopWatch() {
        if (state.observer) state.observer.disconnect();
        state.observer = null;
        state.watching = false;
        state.pendingMutations = 0;
        updateInspector();
    }
    function handleMutations(mutations) {
        if (!active()) { leavePage(); return; }
        if (!state.watching || !state.selected) return;
        const stamp = new Date().toISOString();
        let changed = 0;
        for (const mutation of mutations) {
            if (changed >= 8) break;
            if (isOurUI(mutation.target)) continue;
            if (mutation.type === "childList" &&
                Array.prototype.every.call(mutation.addedNodes, isOurUI) &&
                Array.prototype.every.call(mutation.removedNodes, isOurUI)) continue;
            const detail = mutation.type === "characterData" ? "text node changed (content omitted)" : mutation.type === "attributes"
                ? `attribute ${mutation.attributeName} on ${describe(mutation.target)}`
                : `childList (+${mutation.addedNodes.length}/-${mutation.removedNodes.length}) on ${describe(mutation.target)}`;
            state.changeLog.push(`[${stamp}] ${detail}`);
            changed++;
        }
        while (state.changeLog.length > LIMITS.mutations) state.changeLog.shift();
        if (changed) {
            state.pendingMutations += changed;
            if (!state.mutationLogPending) {
                state.mutationLogPending = true;
                scheduleFrame(() => {
                    state.mutationLogPending = false;
                    const count = state.pendingMutations;
                    state.pendingMutations = 0;
                    if (!active()) { leavePage(); return; }
                    if (count && state.watching) updateInspector();
                    if (count && state.watching) log(`DOM watch: ${count} sampled change(s) near ${describe(state.selected)}`, "DEBUG");
                });
            }
        }
        checkSelection();
    }
    function parentOf(node) {
        return node.parentNode || (node.nodeType === 11 ? node.host : null);
    }
    function checkSelection() {
        if (!state.selected) return;
        if (!active()) { leavePage(); return; }
        if (!state.selected.isConnected || isOurUI(state.selected)) {
            warn("DOM selection detached or replaced. Pick again.");
            stopInspection();
        } else if (state.ancestors.some((node, i) => node !==
            parentOf(i ? state.ancestors[i - 1] : state.selected))) {
            observeParents();
        }
    }
    function observeParents() {
        if (state.parentObserver) state.parentObserver.disconnect();
        state.ancestors = [];
        if (!state.selected || typeof MutationObserver === "undefined") return;
        state.parentObserver = new MutationObserver(records => {
            if (state.watching) handleMutations(records);
            else checkSelection();
        });
        for (let node = state.selected.parentNode; node; node = parentOf(node)) {
            state.ancestors.push(node);
            state.parentObserver.observe(node, { childList: true });
        }
    }
    function watchElement(element = state.selected) {
        if (!active() || !isElement(element) || isOurUI(element) || !element.isConnected || element === document.documentElement || element === document.body) {
            warn("DOM watch requires a specific element, not the document root/body.");
            return false;
        }
        if (typeof MutationObserver === "undefined") {
            warn("MutationObserver is unavailable in this WebView.");
            return false;
        }
        stopWatch();
        if (element !== state.selected && !inspectElement(element)) return false;
        state.changeLog.length = 0;
        // Observe the chosen subtree and direct child lists along its ancestor chain.
        state.observer = new MutationObserver(handleMutations);
        state.observer.observe(element, {
            attributes: true, childList: true, characterData: true, subtree: true,
            attributeFilter: ["class", "id", "role", "aria-expanded", "hidden", "disabled", "data-state"]
        });
        state.watching = true;
        info(`DOM watch enabled: ${describe(element)}`);
        updateInspector();
        return true;
    }
    function moveSelection(direction) {
        const selected = state.selected;
        if (!isElement(selected)) return;
        const next = direction === "parent" ? selected.parentElement : selected.firstElementChild;
        if (next && next !== document.body && next !== document.documentElement) inspectElement(next);
    }
    function inspectElement(element) {
        if (!active() || !isElement(element) || !element.isConnected || (element.ownerDocument && element.ownerDocument !== document) || isOurUI(element) || !ensureUI()) return false;
        if (state.watching && state.selected !== element) stopWatch();
        state.selected = element;
        observeParents();
        if (state.resizeObserver) state.resizeObserver.disconnect();
        if (typeof ResizeObserver === "function") {
            state.resizeObserver = new ResizeObserver(onViewportChanged);
            state.resizeObserver.observe(element);
        }
        state.changeLog.length = 0;
        showPanel("inspect");
        info(`DOM selected: ${describe(element)} | ${makeSelector(element)}`);
        return true;
    }
    function inspect() {
        if (!active() || !showPanel("inspect")) return false;
        startPicker();
        return true;
    }
    function stopInspection() {
        stopPicker();
        stopWatch();
        state.selected = null;
        if (state.parentObserver) state.parentObserver.disconnect();
        state.parentObserver = null;
        state.ancestors = [];
        if (state.resizeObserver) state.resizeObserver.disconnect();
        state.resizeObserver = null;
        state.changeLog.length = 0;
        removeHighlight();
        setViewportListeners(false);
        if (!state.destroyed && state.root && state.root.isConnected && !state.root.hidden) showPanel("logs");
        state.panelMode = "logs";
        if (state.inspectorText) state.inspectorText.textContent = "";
    }
    async function copyInspection(button = null) {
        if (state.destroyed) return false;
        if (!active() || !state.selected || !state.selected.isConnected) { showCopyResult(button, "No selection"); return false; }
        const result = await writeClipboard(getInspectionReport());
        showCopyResult(button, result ? "Copied!" : "Failed");
        return result;
    }

    /* ---------- Compact UI, created on first use ---------- */
    function createButton(text, label, handler) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = text;
        button.title = label;
        button.setAttribute("aria-label", label);
        button.className = `${id}-btn`;
        button.addEventListener("click", handler);
        state.controls.set(button, handler);
        return button;
    }
    function ensureStyles() {
        if (state.destroyed) return;
        if (state.style && state.style.isConnected) return;
        if (!document.head && !document.body) return;
        const style = document.createElement("style");
        markUI(style);
        style.id = `${id}-styles`;
        style.textContent = `
          @keyframes ${id}-reset {from{opacity:.7}to{opacity:1}}
          .${id}-flash{animation:${id}-reset 1.3s ease 1}
          #${id}{position:fixed;right:12px;bottom:12px;width:min(430px,calc(100vw - 24px));
            height:320px;max-height:70vh;display:flex;flex-direction:column;gap:8px;padding:10px;
            background:#191919;color:#e2ffe7;border:1px solid #46db85;border-radius:8px;
            box-shadow:0 6px 25px #0009;box-sizing:border-box;font:12px/1.45 monospace;
            z-index:2147483647;touch-action:manipulation}
          #${id}[hidden],#${id} [hidden]{display:none!important}
          #${id} button{font:11px/1.2 sans-serif;min-height:30px;cursor:pointer}
          #${id} .${id}-btn{border:1px solid #616161;border-radius:4px;background:#292929;
            color:#fff;padding:6px;touch-action:manipulation}
          #${id} .${id}-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
          #${id} .${id}-title{font-weight:bold;flex:1 1 120px;min-width:0;overflow:hidden;text-overflow:ellipsis}
          #${id} .${id}-body{flex:1;min-height:0;overflow:auto;white-space:pre-wrap;
            overflow-wrap:anywhere;user-select:text}
          #${id} .${id}-actions{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:5px}
          #${id} .${id}-status{font-size:11px;color:#ace3fc}
          #${id} button:focus-visible{outline:2px solid #91dfff;outline-offset:2px}
          @media(max-width:480px){#${id}{right:8px;bottom:8px;width:calc(100vw - 16px);
            height:290px;font-size:11px}}
          @media(prefers-reduced-motion:reduce){.${id}-flash{animation:none}}
        `;
        (document.head || document.body).appendChild(style);
        state.style = style;
    }
    function ensureUI() {
        if (state.destroyed || typeof document === "undefined") return false;
        if (state.root && state.root.isConnected && state.observedBody === document.body) { ensureStyles(); return true; }
        if (state.root && !state.uiObserver && state.root.isConnected) { ensureStyles(); return true; }
        if (state.root) releasePanel();
        if (!document.body) return false;
        ensureStyles();
        const root = document.createElement("section");
        markUI(root);
        root.id = id;
        root.hidden = true;
        root.setAttribute("aria-label", `Debug console: ${namespace}`);
        const toolbar = document.createElement("div");
        toolbar.className = `${id}-toolbar`;
        const title = document.createElement("span");
        title.className = `${id}-title`;
        title.textContent = `🪲 ${namespace}`;
        toolbar.append(title,
            createButton("Copy", "Copy logs", function () { void copy(this); }),
            createButton("Clear", "Clear logs", clear),
            createButton("🔍", "Inspect Torn DOM element", inspect),
            createButton("Hide", "Hide debugger", () => toggleView()));
        const logArea = document.createElement("pre");
        logArea.className = `${id}-body`;
        logArea.style.margin = "0";
        const inspector = document.createElement("div");
        inspector.className = `${id}-body`;
        inspector.hidden = true;
        const actions = document.createElement("div");
        actions.className = `${id}-actions`;
        actions.append(
            createButton("Pick", "Pick element by tapping it", startPicker),
            createButton("↑ Parent", "Inspect parent element", () => moveSelection("parent")),
            createButton("↓ Child", "Inspect first child element", () => moveSelection("child")),
            createButton("Watch", "Watch selected element for DOM mutations", () => { watchElement(); }),
            createButton("Stop watch", "Stop recording changes", stopWatch),
            createButton("Copy DOM", "Copy sanitized DOM report", function () { void copyInspection(this); }),
            createButton("Exit", "Close inspector", stopInspection));
        const status = document.createElement("div");
        status.className = `${id}-status`;
        const details = document.createElement("pre");
        details.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;margin:5px 0;font:inherit";
        inspector.append(actions, status, details);
        root.append(toolbar, logArea, inspector);
        document.body.appendChild(root);
        Object.assign(state, { root, logArea, inspector, inspectorText: details, statusBar: status });
        attachUIObserver();
        return true;
    }
    function releasePanel() {
        if (state.uiObserver) state.uiObserver.disconnect();
        state.uiObserver = state.observedBody = null;
        for (const [button, handler] of state.controls) {
            button.removeEventListener("click", handler);
            const saved = state.statuses.get(button);
            if (saved) {
                clearTimeout(saved.timer);
                button.replaceChildren(...saved.nodes);
                state.statuses.delete(button);
            }
        }
        state.controls.clear();
        stopInspection();
        if (state.root) state.root.remove();
        state.root = state.logArea = state.inspector = state.inspectorText = state.statusBar = null;
    }
    function attachUIObserver() {
        if (typeof MutationObserver === "undefined" || !document.body) return;
        if (state.uiObserver) state.uiObserver.disconnect();
        // Only direct children of body, not the constantly changing React subtree.
        state.uiObserver = new MutationObserver(() => {
            if (state.root && (!state.root.isConnected || state.observedBody !== document.body)) {
                releasePanel();
            }
        });
        state.uiObserver.observe(document.body, { childList: true });
        if (document.documentElement) state.uiObserver.observe(document.documentElement, { childList: true });
        state.observedBody = document.body;
    }
    function showPanel(panel) {
        if (!ensureUI()) return false;
        state.root.hidden = false;
        state.panelMode = panel;
        setViewportListeners(panel === "inspect");
        state.logArea.hidden = panel !== "logs";
        state.inspector.hidden = panel !== "inspect";
        if (panel === "logs") renderLogs();
        else updateInspector();
        return true;
    }
    function toggleView() {
        if (!ensureUI()) return false;
        if (!state.root.hidden) {
            // A hidden debugger must not keep an active DOM picker or watch.
            stopInspection();
            state.root.hidden = true;
            return false;
        }
        showPanel("logs");
        return true;
    }

    function destroy() {
        if (state.destroyed) return;
        state.destroyed = true;
        releasePanel();

        for (const handle of state.frames) {
            if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(handle);
        }
        state.frames.clear();
        for (const [button, saved] of state.statuses) {
            clearTimeout(saved.timer);
            button.replaceChildren(...saved.nodes);
        }
        state.statuses.clear();
        if (state.style) state.style.remove();
        removeHighlight();
        state.root = state.logArea = state.inspector = state.inspectorText = state.statusBar = state.style = null;
        clear();
    }

    return Object.freeze({
        log, info, warn, error, copy, clear, toggleView,
        inspect, inspectElement, watchElement, stopInspection,
        getInspectionReport, copyInspection, destroy
    });
}

})(typeof GM_info !== "undefined" && GM_info?.script?.name ? GM_info : {script:{name:"Wookie Mission Guard"}});
