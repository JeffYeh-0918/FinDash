// 逐筆同步引擎（V27.7.7c-2）：本機 ⇄ Supabase（每筆一列）。不碰畫面、不直接碰網路（透過 backend），可直接用 Node 測試。
// 對外介面與舊的 createSyncEngine 相同（markEdited / pushNow / syncFromCloud / setHold / setDirty / resetRev / initialState / markOffline / isDirty / getRev），
// 所以畫面端的 22 個 pushToCloud() 呼叫點完全不用改。
//
// 運作方式：
//  · 不追蹤每個操作，而是「每次由目前清單重算每一筆的指紋，和上次同步成功時的快照比對」→ 差異就是要上傳的新增／修改／刪除。
//    快照存在本機，離線、關掉 App 再開都還在，離線記帳照常有效。
//  · 同一天內的順序存成 sort_order（當天最下面＝0，越上面越大），每次由清單重算；只有名次變動的列才會被上傳（新增排在最上面時只多一筆）。
//  · 刪除：直接刪除。使用者有 10 秒可以復原，所以刪除延後到復原期過了才上傳；本機突然變成全空（例如瀏覽器資料被清掉）時要先確認。
//  · 拉取：取「有變動的列」＋「雲端全部 ID」（用來發現別台刪除的）；本機剛刪、還沒上傳的列，不會被雲端的舊內容復活。
//  · 衝突：同一筆被兩台各自修改，後寫入者為準（與設計一致，每人獨自使用）。
import { buildRows, diffRows, mergePulled, settingsFp, sameSettings, fpRow, compareIds, TABLE } from '../logic/rowsync.js';

const OVERLAP_MS = 60000;   // 拉取時往前多抓 1 分鐘：別台的交易晚一點才完成，也不會漏
const CHUNK = 200;

const chunks = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };
const maxUpdated = (rows, prev = '') => rows.reduce((m, r) => (r.updated_at && r.updated_at > m ? r.updated_at : m), prev);

export const createRowSyncEngine = ({
    backend, storage, getData, hooks = {}, isOnline = () => true, debounceMs = 800, retryMs = 300, undoMs = 10000,
    now = () => Date.now(), deviceId = '', keys = {}
}) => {
    const K = { snap: 'findash_sb_snap_v1', cursor: 'findash_sb_cursor_v1', init: 'findash_sb_init_v1', dirty: 'findash_sb_dirty_v1', ...keys };
    const h = {
        onState() {}, onBusy() {}, applyRows() {}, nextTick: () => Promise.resolve(), afterApply() {}, afterSync() {},
        onFailure() {}, confirm: async () => false, chooseFirst: async () => null, ...hooks
    };
    const load = (k, d) => { try { const v = storage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
    let snap = load(K.snap, null) || { e: {}, t: {}, s: '' };            // 上次同步成功時，每一筆的指紋
    let cursor = load(K.cursor, null) || { e: '', t: '', s: '' };         // 拉取游標（雲端的 updated_at）
    let initDone = storage.getItem(K.init) === '1';                       // 第一次同步（決定資料方向）是否已完成
    let dirty = storage.getItem(K.dirty) === '1';
    let suppress = false, hold = false, pushing = false, syncing = false, editSeq = 0, pushTimer = null;
    let wipeOk = false, wipeDeclined = false, wipeSeen = 0;
    const delSeen = {};                                                    // 「kind+id」→ 第一次發現被刪除的時間（復原期計時）

    const save = () => { storage.setItem(K.snap, JSON.stringify(snap)); storage.setItem(K.cursor, JSON.stringify(cursor)); };
    const setDirty = (v) => { dirty = !!v; storage.setItem(K.dirty, dirty ? '1' : '0'); };
    const localState = () => {
        const d = getData();
        return { e: buildRows('e', d.expenses, deviceId), t: buildRows('t', d.stockTrades, deviceId), settings: d.settings, sFp: settingsFp(d.settings) };
    };
    const schedule = (ms) => { clearTimeout(pushTimer); pushTimer = setTimeout(() => { pushNow(); }, ms); };

    const markEdited = () => {
        if (suppress || hold) return;
        editSeq++;
        setDirty(true);
        clearTimeout(pushTimer);
        if (!initDone) return;                                   // 第一次同步還沒完成：只留記號，不上傳
        if (!isOnline()) { h.onState('offline'); return; }
        h.onState('dirty');
        schedule(debounceMs);
    };

    // force＝使用者明確要求（例如「初始化」）：略過復原等待與「本機全空」確認
    const pushNow = async (force = false) => {
        if (hold || pushing || !initDone) return false;
        if (!isOnline()) { h.onState('offline'); return false; }
        pushing = true;
        const seq = editSeq;
        try {
            const user = await backend.getUser();
            if (!user) { h.onState('dirty'); return false; }
            h.onState('syncing');
            const cur = localState();
            const dE = diffRows(cur.e, snap.e), dT = diffRows(cur.t, snap.t);
            const sChanged = !sameSettings(snap.s, cur.settings);

            // 本機突然全空（上次同步時有資料）：多半是瀏覽器資料被清掉或程式異常，不是使用者刪的 → 先問
            const snapTotal = Object.keys(snap.e).length + Object.keys(snap.t).length;
            const curTotal = cur.e.length + cur.t.length;
            if (curTotal > 0) { wipeDeclined = false; wipeSeen = 0; }
            if (!force && !wipeOk && curTotal === 0 && snapTotal > 0) {
                if (wipeDeclined) { h.onState('dirty'); return false; }
                // 剛刪光的話，使用者還有 10 秒可以復原：先等復原期過了，才會問要不要連雲端一起清空
                const tw = now();
                if (!wipeSeen) wipeSeen = tw;
                if (tw - wipeSeen < undoMs) { h.onState('dirty'); schedule(wipeSeen + undoMs - tw + 50); return false; }
                if (!(await h.confirm('wipe', { count: snapTotal }))) {
                    wipeDeclined = true; h.onState('dirty');
                    if (!syncing && h.onWipeDeclined) setTimeout(() => h.onWipeDeclined(), 0);   // 使用者選了「取消」：自動以雲端為準補回，不必再按「同步」
                    return false;
                }
                wipeOk = true;
            }

            // 刪除要等復原期過了才上傳（按了復原，列又回來了，就不會有「刪除又重建」）
            const t0 = now();
            const pend = new Set([...dE.deletes.map((i) => 'e' + i), ...dT.deletes.map((i) => 't' + i)]);
            Object.keys(delSeen).forEach((k) => { if (!pend.has(k)) delete delSeen[k]; });
            let wait = 0;
            const ready = (kind, id) => {
                if (force || wipeOk) return true;
                const key = kind + id;
                if (!(key in delSeen)) delSeen[key] = t0;
                const left = delSeen[key] + undoMs - t0;
                if (left <= 0) return true;
                wait = wait ? Math.min(wait, left) : left;
                return false;
            };
            const delE = dE.deletes.filter((id) => ready('e', id));
            const delT = dT.deletes.filter((id) => ready('t', id));

            for (const [kind, d] of [['e', dE], ['t', dT]]) {
                for (const part of chunks(d.upserts, CHUNK)) {
                    await backend.upsertRows(TABLE[kind], part.map((b) => b.row));
                    part.forEach((b) => { snap[kind][b.id] = b.fp; });
                    save();
                }
            }
            for (const [kind, ids] of [['e', delE], ['t', delT]]) {
                for (const part of chunks(ids, CHUNK)) {
                    await backend.deleteRows(TABLE[kind], part);
                    part.forEach((id) => { delete snap[kind][id]; delete delSeen[kind + id]; });
                    save();
                }
            }
            if (sChanged) {
                const r = await backend.pushSettings(cur.settings);
                if (r.status !== 'success') throw new Error(r.message || '設定上傳失敗');
                snap.s = cur.sFp;
                if (r.updatedAt) cursor.s = r.updatedAt;
                save();
            }
            wipeOk = false; wipeSeen = 0;
            if (seq === editSeq && !wait) { setDirty(false); h.onState('ok'); }
            else { h.onState('dirty'); schedule(wait ? wait + 50 : retryMs); }   // 上傳期間又有修改，或還有刪除在等復原期
            return true;
        } catch (e) {
            console.warn('上傳新版雲端失敗:', e);
            h.onState('error');
            h.onFailure(true, e && e.message);
            return false;
        } finally {
            pushing = false;
        }
    };

    // 套用到畫面：期間的變動不算「使用者修改」
    const applyToApp = async (payload) => {
        suppress = true;
        try { h.applyRows(payload); await h.nextTick(); } finally { suppress = false; }
        h.afterApply();
    };
    const resnap = (kind, ids, cur) => { const m = new Map(cur[kind].map((b) => [b.id, b.fp])); ids.forEach((id) => { if (m.has(id)) snap[kind][id] = m.get(id); }); };

    const pull = async () => {
        // 本機突然全空、但上次同步時有資料、也沒有「剛刪除、還在等復原期」的紀錄 → 不是使用者刪的（例如瀏覽器資料被清掉）：
        // 把快照清掉，雲端的每一筆就會被當成「本機沒有的新資料」補回來，而不是被當成「本機已刪除」
        {
            const d0 = getData();
            if (!dirty && !Object.keys(delSeen).length && d0.expenses.length + d0.stockTrades.length === 0 && Object.keys(snap.e).length + Object.keys(snap.t).length > 0) {
                snap.e = {}; snap.t = {}; cursor.e = ''; cursor.t = '';
            }
        }
        const [idsE, idsT] = await Promise.all([backend.listIds('expenses'), backend.listIds('stock_trades')]);
        const since = (c) => (c ? new Date(Date.parse(c) - OVERLAP_MS).toISOString() : '');
        let [chE, chT] = await Promise.all([backend.fetchChanged('expenses', since(cursor.e)), backend.fetchChanged('stock_trades', since(cursor.t))]);
        const sr = await backend.fetchSettings();
        if (sr.status !== 'success') throw new Error(sr.message || '讀取設定失敗');
        // 補抓：雲端有、本機沒有、快照也沒有、又不在這次變動裡的（例如游標遺失）
        const fill = async (kind, ids, changed) => {
            const d = getData(), local = kind === 'e' ? d.expenses : d.stockTrades;
            const have = new Set(local.map((x) => String(x.id))), got = new Set(changed.map((r) => String(r.id)));
            const missing = ids.filter((id) => !have.has(id) && !(id in snap[kind]) && !got.has(id));
            return missing.length ? changed.concat(await backend.fetchRowsByIds(TABLE[kind], missing)) : changed;
        };
        chE = await fill('e', idsE, chE);
        chT = await fill('t', idsT, chT);

        // ↓↓ 從這裡到套用之間不再有 await：用「最新」的本機資料合併，不會蓋掉讀取期間使用者的修改
        const d = getData();
        const cur0 = localState();
        const echo = (kind, rows) => {                                   // 自己剛上傳的列回來了、內容沒變：略過，不重新套用
            const m = new Map(cur0[kind].map((b) => [b.id, b.fp]));
            return rows.filter((r) => m.get(String(r.id)) !== fpRow(kind, r));
        };
        const mE = mergePulled({ kind: 'e', local: d.expenses, changed: echo('e', chE), remoteIds: idsE, snapMap: snap.e });
        const mT = mergePulled({ kind: 't', local: d.stockTrades, changed: echo('t', chT), remoteIds: idsT, snapMap: snap.t });
        const localSettingsUntouched = sameSettings(snap.s, cur0.settings);
        const newSettings = sr.data && Object.keys(sr.data).length && sr.updatedAt && sr.updatedAt !== cursor.s && localSettingsUntouched ? sr.data : null;

        if (mE.changedCount || mT.changedCount || newSettings) {
            await applyToApp({ expenses: mE.changedCount ? mE.list : undefined, stockTrades: mT.changedCount ? mT.list : undefined, settings: newSettings || undefined });
        }
        const cur = localState();
        mE.removed.forEach((id) => { delete snap.e[id]; });
        mT.removed.forEach((id) => { delete snap.t[id]; });
        resnap('e', mE.touched, cur); resnap('t', mT.touched, cur);
        if (newSettings) { snap.s = cur.sFp; cursor.s = sr.updatedAt; }
        cursor.e = maxUpdated(chE, cursor.e);
        cursor.t = maxUpdated(chT, cursor.t);
        save();
    };

    // 第一次同步：決定資料方向（之後才會進入一般的逐筆同步）
    const firstSync = async () => {
        const d0 = getData();
        const [idsE, idsT, sr] = await Promise.all([backend.listIds('expenses'), backend.listIds('stock_trades'), backend.fetchSettings()]);
        if (sr.status !== 'success') throw new Error(sr.message || '讀取設定失敗');
        const remoteCount = idsE.length + idsT.length;
        const localCount = d0.expenses.length + d0.stockTrades.length;
        const cloudSettings = sr.data && Object.keys(sr.data).length ? sr : null;
        const finish = () => { initDone = true; storage.setItem(K.init, '1'); save(); };

        const download = async () => {
            const [rowsE, rowsT] = await Promise.all([backend.fetchChanged('expenses', ''), backend.fetchChanged('stock_trades', '')]);
            const mE = mergePulled({ kind: 'e', local: [], changed: rowsE, remoteIds: idsE, snapMap: {} });
            const mT = mergePulled({ kind: 't', local: [], changed: rowsT, remoteIds: idsT, snapMap: {} });
            await applyToApp({ expenses: mE.list, stockTrades: mT.list, settings: cloudSettings ? cloudSettings.data : undefined });
            const cur = localState();
            snap = { e: {}, t: {}, s: cloudSettings ? cur.sFp : '' };
            cur.e.forEach((b) => { snap.e[b.id] = b.fp; });
            cur.t.forEach((b) => { snap.t[b.id] = b.fp; });
            cursor = { e: maxUpdated(rowsE), t: maxUpdated(rowsT), s: cloudSettings ? cloudSettings.updatedAt || '' : '' };
            finish();
            if (!cloudSettings) { setDirty(true); schedule(retryMs); }   // 雲端還沒有設定 → 把本機設定傳上去
        };
        const uploadAll = async (remoteIdsE, remoteIdsT) => {
            // 快照記成「雲端有、指紋空白」：比對時本機每一筆都會上傳，雲端獨有的會被刪除
            snap = { e: {}, t: {}, s: '' };
            remoteIdsE.forEach((id) => { snap.e[id] = ''; });
            remoteIdsT.forEach((id) => { snap.t[id] = ''; });
            cursor = { e: '', t: '', s: '' };
            finish();
            setDirty(true);
            const ok = await pushNow(true);
            if (!ok) throw new Error('上傳失敗，稍後會自動重試。');
        };

        // 合併：雲端獨有的下載、這台獨有的上傳，兩邊都不刪；同一個 ID 以雲端的內容為準；設定：雲端有就用雲端的，沒有才上傳這台的
        const mergeBoth = async () => {
            const [rowsE, rowsT] = await Promise.all([backend.fetchChanged('expenses', ''), backend.fetchChanged('stock_trades', '')]);
            const d = getData();
            const mE = mergePulled({ kind: 'e', local: d.expenses, changed: rowsE, remoteIds: idsE, snapMap: {} });
            const mT = mergePulled({ kind: 't', local: d.stockTrades, changed: rowsT, remoteIds: idsT, snapMap: {} });
            await applyToApp({ expenses: mE.list, stockTrades: mT.list, settings: cloudSettings ? cloudSettings.data : undefined });
            // 快照＝「雲端現在的樣子」：這台獨有的不在快照裡，會被當成新增上傳；名次因合併而變動的列也會被上傳
            snap = { e: {}, t: {}, s: cloudSettings ? localState().sFp : '' };
            rowsE.forEach((r) => { snap.e[String(r.id)] = fpRow('e', r); });
            rowsT.forEach((r) => { snap.t[String(r.id)] = fpRow('t', r); });
            cursor = { e: maxUpdated(rowsE), t: maxUpdated(rowsT), s: cloudSettings ? cloudSettings.updatedAt || '' : '' };
            finish();
            setDirty(true);
            const ok = await pushNow(true);
            if (!ok) throw new Error('上傳失敗，稍後會自動重試。');
        };

        if (remoteCount === 0 && localCount === 0) {
            if (cloudSettings) await download(); else { snap = { e: {}, t: {}, s: '' }; cursor = { e: '', t: '', s: '' }; finish(); setDirty(true); schedule(retryMs); }
            return 'ok';
        }
        if (remoteCount === 0) {
            if (!(await h.confirm('first-upload', { localCount, localE: d0.expenses.length, localT: d0.stockTrades.length }))) return 'cancelled';
            await uploadAll([], []);
            return 'ok';
        }
        if (localCount === 0) { await download(); return 'ok'; }
        const ce = compareIds(d0.expenses.map((x) => x.id), idsE), ct = compareIds(d0.stockTrades.map((x) => x.id), idsT);
        const choice = await h.chooseFirst({
            cloudCount: remoteCount, localCount,
            cloudOnly: ce.cloudOnly + ct.cloudOnly, localOnly: ce.localOnly + ct.localOnly, both: ce.both + ct.both,
            // 依類型分開的筆數（視窗用表格並排顯示）
            e: { cloud: idsE.length, local: d0.expenses.length, cloudOnly: ce.cloudOnly, localOnly: ce.localOnly, both: ce.both },
            t: { cloud: idsT.length, local: d0.stockTrades.length, cloudOnly: ct.cloudOnly, localOnly: ct.localOnly, both: ct.both }
        });
        if (choice === 'merge') { await mergeBoth(); return 'ok'; }
        if (choice === 'cloud') { await download(); return 'ok'; }
        if (choice === 'local') { await uploadAll(idsE, idsT); return 'ok'; }
        return 'cancelled';
    };

    // 回傳：'offline' | 'no-login' | 'busy' | 'aborted' | 'cancelled' | 'synced' | 'failed'
    const syncFromCloud = async ({ silent = false } = {}) => {
        if (syncing) return 'busy';
        if (!isOnline()) { h.onState('offline'); return 'offline'; }
        syncing = true;
        h.onBusy(true);
        h.onState('syncing');
        try {
            const user = await backend.getUser();
            if (!user) { h.onState(initDone ? 'dirty' : 'local'); return 'no-login'; }
            if (!initDone) {
                const r = await firstSync();
                if (r !== 'ok') { h.onState('local'); return r; }
            } else {
                if (dirty && !(await pushNow())) {
                    if (!wipeDeclined) return 'aborted';
                    // 使用者剛才選了「取消」（不刪雲端）：本機這份全空的資料不算數，這次按「同步」改以雲端為準補回
                    wipeDeclined = false; wipeSeen = 0;
                    Object.keys(delSeen).forEach((k) => { delete delSeen[k]; });
                    snap.e = {}; snap.t = {}; cursor.e = ''; cursor.t = '';
                    setDirty(false);
                }
                await pull();
            }
            h.onState(dirty ? 'dirty' : 'ok');
            h.afterSync();
            return 'synced';
        } catch (e) {
            console.warn('同步失敗:', e);
            h.onState('error');
            h.onFailure(silent, e && e.message);
            return 'failed';
        } finally {
            syncing = false;
            h.onBusy(false);
        }
    };

    return {
        markEdited, pushNow, syncFromCloud,
        setHold: (v) => { hold = !!v; if (hold) clearTimeout(pushTimer); },
        setDirty,
        resetRev: () => { snap = { e: {}, t: {}, s: '' }; cursor = { e: '', t: '', s: '' }; initDone = false; storage.removeItem(K.init); save(); },
        allowWipe: () => { wipeOk = true; },
        initialState: () => (initDone ? (!isOnline() ? 'offline' : dirty ? 'dirty' : 'idle') : 'local'),
        markOffline: () => { if (initDone) h.onState('offline'); },
        isDirty: () => dirty,
        getRev: () => (initDone ? 'sb' : null),
        isInitDone: () => initDone
    };
};
