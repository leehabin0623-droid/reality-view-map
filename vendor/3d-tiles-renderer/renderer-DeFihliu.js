// \0rolldown/runtime.js
var e = Object.defineProperty, t = (t, n) => {
	let r = Object.setPrototypeOf({}, null);
	for (var i in t) e(r, i, {
		get: t[i],
		enumerable: !0
	});
	return n & 1 || e(r, Symbol.toStringTag, { value: "Module" }), n & 2 ? r : Object.preventExtensions(r);
};
// src/core/renderer/utilities/urlExtension.js
function n(e) {
	try {
		let t = typeof location < "u" ? location.href : void 0;
		return new URL(e, t).origin;
	} catch {
		return null;
	}
}
function r(e) {
	if (!e) return null;
	let t = e.length, n = e.indexOf("?"), r = e.indexOf("#");
	n !== -1 && (t = Math.min(t, n)), r !== -1 && (t = Math.min(t, r));
	let i = e.lastIndexOf(".", t), a = e.lastIndexOf("/", t), o = e.indexOf("://");
	return o !== -1 && o + 2 === a || i === -1 || i < a ? null : e.substring(i + 1, t) || null;
}
// src/core/renderer/utilities/Scheduler.js
var i = class {
	static pending = /* @__PURE__ */ new Map();
	static session = null;
	static setXRSession(e) {
		e !== this.session && (this.flushPending(), this.session = e);
	}
	static requestAnimationFrame(e) {
		let { session: t, pending: n } = this, r, i = () => {
			n.delete(r), e();
		};
		return r = t ? t.requestAnimationFrame(i) : requestAnimationFrame(i), n.set(r, e), r;
	}
	static cancelAnimationFrame(e) {
		let { pending: t, session: n } = this;
		t.delete(e), n ? n.cancelAnimationFrame(e) : cancelAnimationFrame(e);
	}
	static flushPending() {
		this.pending.forEach((e, t) => {
			e(), this.cancelAnimationFrame(t);
		});
	}
}, a = class {
	constructor() {
		this._owners = /* @__PURE__ */ new Map(), this._references = /* @__PURE__ */ new Map(), this._totalBytes = 0;
	}
	track(e, t, n = {}) {
		let r = this._owners.get(e);
		if (r || (r = /* @__PURE__ */ new Set(), this._owners.set(e, r)), r.has(t)) return;
		r.add(t);
		let i = this._references.get(t);
		if (!i) {
			let { label: e = null, bytes: r = 0, dispose: a = null } = n;
			i = {
				count: 0,
				label: e,
				bytes: Math.round(r),
				dispose: a
			}, this._references.set(t, i), this._totalBytes += i.bytes;
		}
		i.count++;
	}
	release(e, t) {
		let n = this._owners.get(e);
		n && n.has(t) && (n.delete(t), n.size === 0 && this._owners.delete(e), this._releaseReference(t));
	}
	releaseAll(e) {
		let t = this._owners.get(e);
		t && (this._owners.delete(e), t.forEach((e) => this._releaseReference(e)));
	}
	getBytes(e, t = null) {
		let n = this._owners.get(e);
		if (!n) return 0;
		let r = 0;
		return n.forEach((e) => {
			let n = this._references.get(e);
			(t === null || n.label === t) && (r += n.bytes);
		}), r;
	}
	getTotalBytes() {
		return this._totalBytes;
	}
	getBytesByLabel(e = {}) {
		return this._references.forEach(({ label: t, bytes: n }) => {
			e[t] = (e[t] || 0) + n;
		}), e;
	}
	_releaseReference(e) {
		let t = this._references.get(e);
		t.count--, t.count === 0 && (this._references.delete(e), this._totalBytes -= t.bytes, t.dispose && t.dispose(e));
	}
}, o = 2 ** 30, s = class {
	get cachedBytes() {
		return this.resourceTracker.getTotalBytes();
	}
	get unloadPriorityCallback() {
		return this._unloadPriorityCallback;
	}
	set unloadPriorityCallback(e) {
		e.length === 1 ? (console.warn("LRUCache: \"unloadPriorityCallback\" function has been changed to take two arguments."), this._unloadPriorityCallback = (t, n) => {
			let r = e(t), i = e(n);
			return r < i ? -1 : +(r > i);
		}) : this._unloadPriorityCallback = e;
	}
	constructor() {
		this.minSize = 6e3, this.maxSize = 8e3, this.minBytesSize = .3 * o, this.maxBytesSize = .4 * o, this.unloadPercent = .05, this.autoMarkUnused = !0, this.resourceTracker = new a(), this.itemSet = /* @__PURE__ */ new Map(), this.usedSet = /* @__PURE__ */ new Set(), this.callbacks = /* @__PURE__ */ new Map(), this.unloadingHandle = -1, this.loadedSet = /* @__PURE__ */ new Set(), this._unloadPriorityCallback = null, this._itemList = [];
		let e = this.itemSet;
		this.defaultPriorityCallback = (t) => e.get(t);
	}
	isFull() {
		return this.itemSet.size >= this.maxSize || this.resourceTracker.getTotalBytes() >= this.maxBytesSize;
	}
	getMemoryUsage(e) {
		return console.warn("LRUCache: \"getMemoryUsage\" is deprecated. Use \"resourceTracker.getBytes\", instead."), this.resourceTracker.getBytes(e);
	}
	setMemoryUsage(e, t) {
		console.warn("LRUCache: \"setMemoryUsage\" is deprecated and does nothing. Track memory with \"resourceTracker\", instead.");
	}
	add(e, t) {
		let n = this.itemSet;
		if (n.has(e) || this.isFull()) return !1;
		let r = this.usedSet, i = this.callbacks;
		return r.add(e), n.set(e, Date.now()), i.set(e, t), !0;
	}
	has(e) {
		return this.itemSet.has(e);
	}
	remove(e) {
		let t = this.usedSet, n = this.itemSet, r = this.callbacks, i = this.loadedSet;
		return n.has(e) ? (r.get(e)(e), t.delete(e), n.delete(e), r.delete(e), i.delete(e), !0) : !1;
	}
	setLoaded(e, t) {
		let { itemSet: n, loadedSet: r } = this;
		n.has(e) && (t === !0 ? r.add(e) : r.delete(e));
	}
	markUsed(e) {
		let t = this.itemSet, n = this.usedSet;
		t.has(e) && !n.has(e) && (t.set(e, Date.now()), n.add(e));
	}
	markUnused(e) {
		this.usedSet.delete(e);
	}
	markAllUnused() {
		this.usedSet.clear();
	}
	isUsed(e) {
		return this.usedSet.has(e);
	}
	unloadUnusedContent() {
		let { unloadPercent: e, minSize: t, maxSize: n, itemSet: r, usedSet: a, loadedSet: o, minBytesSize: s, maxBytesSize: c, resourceTracker: l, _itemList: u } = this, d = r.size - a.size, f = r.size - o.size, p = l.getTotalBytes(), m = Math.max(Math.min(r.size - t, d), 0), h = p - s, g = this.unloadPriorityCallback || this.defaultPriorityCallback, _ = !1, v = m > 0 && d > 0 || f && r.size > n;
		if (d && p > s || f && p > c || v) {
			u.length = r.size;
			let i = 0;
			for (let e of r.keys()) u[i] = e, i++;
			u.sort((e, t) => {
				let n = a.has(e);
				if (n === a.has(t)) {
					let n = o.has(e);
					return n === o.has(t) ? -g(e, t) : n ? 1 : -1;
				}
				return n ? 1 : -1;
			});
			let f = Math.max(t * e, m * e), v = Math.ceil(Math.min(f, d, m)), y = Math.max(e * h, e * s), ee = Math.min(y, h), b = 0, x = 0;
			for (; b < u.length && (l.getTotalBytes() > c || r.size > n);) {
				let e = u[b];
				if (r.has(e)) {
					if (a.has(e) && o.has(e) || l.getTotalBytes() - l.getBytes(e) < c && r.size <= n) break;
					this.remove(e), x++;
				}
				b++;
			}
			for (; b < u.length && (p - l.getTotalBytes() < ee || x < v);) {
				let e = u[b];
				if (r.has(e)) {
					if (a.has(e) || l.getTotalBytes() - l.getBytes(e) < s && x >= v) break;
					this.remove(e), x++;
				}
				b++;
			}
			u.length = 0;
			let S = p - l.getTotalBytes();
			_ = x < m || S < h && x < d, _ &&= x > 0;
		}
		_ && (this.unloadingHandle = i.requestAnimationFrame(() => this.scheduleUnload()));
	}
	scheduleUnload() {
		i.cancelAnimationFrame(this.unloadingHandle), this.scheduled || (this.scheduled = !0, queueMicrotask(() => {
			this.scheduled = !1, this.unloadUnusedContent();
		}));
	}
}, c = class extends DOMException {
	constructor() {
		super("PriorityQueue: Item removed", "AbortError");
	}
}, l = class {
	get running() {
		return this.items.length !== 0 || this.currJobs !== 0;
	}
	constructor() {
		this.maxJobs = 6, this.items = [], this.callbacks = /* @__PURE__ */ new Map(), this.currJobs = 0, this.scheduled = !1, this.autoUpdate = !0, this.priorityCallback = null, this._schedulingCallback = (e) => {
			i.requestAnimationFrame(e);
		}, this._runjobs = () => {
			this.scheduled = !1, this.tryRunJobs();
		};
	}
	sort() {
		let e = this.priorityCallback, t = this.items;
		e !== null && t.sort(e);
	}
	has(e) {
		return this.callbacks.has(e);
	}
	add(e, t) {
		let n = {
			callback: t,
			reject: null,
			resolve: null,
			promise: null
		};
		return n.promise = new Promise((t, r) => {
			let i = this.items, a = this.callbacks;
			n.resolve = t, n.reject = r, i.unshift(e), a.set(e, n), this.autoUpdate && this.scheduleJobRun();
		}), n.promise;
	}
	remove(e) {
		let t = this.items, n = this.callbacks, r = t.indexOf(e);
		if (r !== -1) {
			let i = n.get(e);
			i.promise.catch((e) => {
				if (e.name !== "AbortError") throw e;
			}), i.reject(new c()), t.splice(r, 1), n.delete(e);
		}
	}
	removeByFilter(e) {
		let { items: t } = this;
		for (let n = 0; n < t.length; n++) {
			let r = t[n];
			e(r) && (this.remove(r), n--);
		}
	}
	tryRunJobs() {
		this.sort();
		let e = this.items, t = this.callbacks, n = this.maxJobs, r = 0, i = () => {
			this.currJobs--, this.autoUpdate && this.scheduleJobRun();
		};
		for (; n > this.currJobs && e.length > 0 && r < n;) {
			this.currJobs++, r++;
			let n = e.pop(), { callback: a, resolve: o, reject: s } = t.get(n);
			t.delete(n);
			let c;
			try {
				c = a(n);
			} catch (e) {
				s(e), i();
				continue;
			}
			c instanceof Promise ? c.then(o).catch(s).finally(i) : (o(c), i());
		}
	}
	flush(e) {
		let { items: t, callbacks: n } = this, r = t.indexOf(e);
		if (!n.has(e)) return;
		let { callback: i, resolve: a, reject: o } = n.get(e);
		n.delete(e), t.splice(r, 1);
		let s;
		try {
			s = i(e);
		} catch (e) {
			o(e);
			return;
		}
		return s instanceof Promise ? s.then(a).catch(o) : a(s), s;
	}
	scheduleJobRun() {
		this.scheduled ||= (this._schedulingCallback(this._runjobs), !0);
	}
}, u = class {
	get running() {
		for (let e of this.originQueues.values()) if (e.running) return !0;
		return !1;
	}
	get maxJobsPerOrigin() {
		return this._maxJobsPerOrigin;
	}
	set maxJobsPerOrigin(e) {
		this._maxJobsPerOrigin = e, this.originQueues.forEach((t) => t.maxJobs = e);
	}
	get maxJobs() {
		return this.maxJobsPerOrigin;
	}
	set maxJobs(e) {
		console.warn("DownloadPriorityQueue: \"maxJobs\" is no longer valid and limits jobs per server origin. Use \"maxJobsPerOrigin\", instead."), this.maxJobsPerOrigin = e;
	}
	get priorityCallback() {
		return this._priorityCallback;
	}
	set priorityCallback(e) {
		this._priorityCallback = e, this.originQueues.forEach((t) => t.priorityCallback = e);
	}
	constructor() {
		this.originQueues = /* @__PURE__ */ new Map(), this._itemQueues = /* @__PURE__ */ new WeakMap(), this._maxJobsPerOrigin = 6, this._priorityCallback = null;
	}
	add(e, t, r, i = null) {
		this.originQueues.forEach((e, t) => {
			e.running || this.originQueues.delete(t);
		});
		let a = e === null ? null : n(e), o = this.originQueues.get(a);
		o || (o = new l(), o.maxJobs = this._maxJobsPerOrigin, o.priorityCallback = this._priorityCallback, this.originQueues.set(a, o));
		let s = this._itemQueues.get(t);
		if (s && s !== o && s.has(t)) throw Error("DownloadPriorityQueue: Item is already queued with a different url origin.");
		this._itemQueues.set(t, o);
		let c = o.add(t, r);
		return i !== null && (i.aborted ? this.remove(t) : i.addEventListener("abort", () => this.remove(t), { once: !0 })), c;
	}
	remove(e) {
		let t = this._itemQueues.get(e);
		t && (t.remove(e), this._itemQueues.delete(e));
	}
	has(e) {
		let t = this._itemQueues.get(e);
		return !!(t && t.has(e));
	}
}, d = -1, f = 0, p = 1, m = 2, h = 3, g = 4, _ = 6378137, v = 1 / 298.257223563, y = 6356752.314245179, ee = [
	_,
	_,
	y
], b = {
	inView: !1,
	error: 1e400,
	distanceFromCamera: 1e400
};
function x(e) {
	return e === 4 || e === -1;
}
function S(e, t) {
	return C(e) && e.traversal.lastFrameVisited === t && e.traversal.used;
}
function C(e) {
	return !!e.traversal;
}
function w(e) {
	let { children: t } = e, n = t.length === 0 || C(t[t.length - 1]), r = !e.internal.hasUnrenderableContent || x(e.internal.loadingState);
	return n && r;
}
function T(e) {
	return e.traversal.unconditionallyRefine;
}
function E(e, t, n = !0) {
	if (C(e) && (t.ensureChildrenArePreprocessed(e), e.traversal.lastFrameVisited !== t.frameCount && (e.traversal.wasInFrustum = e.traversal.inFrustum, e.traversal.wasSetActive = e.traversal.active, e.traversal.wasSetVisible = e.traversal.visible, e.traversal.usedLastFrame = e.traversal.used, e.traversal.lastFrameVisited = t.frameCount, e.traversal.used = !1, e.traversal.inFrustum = !1, e.traversal.isLeaf = !1, e.traversal.visible = !1, e.traversal.active = !1, e.traversal.error = 1e400, e.traversal.distanceFromCamera = 1e400, e.traversal.allChildrenReady = !1, e.traversal.allChildrenLoaded = !1, e.traversal.kicked = !1, e.traversal.allUsedChildrenProcessed = !1, n && (t.calculateTileViewErrorWithPlugin(e, b), e.traversal.inFrustum = b.inView, e.traversal.error = b.error, e.traversal.distanceFromCamera = b.distanceFromCamera), e.traversal.unconditionallyRefine = e.internal.hasUnrenderableContent, !e.traversal.unconditionallyRefine))) {
		let t = e.parent;
		for (; t && t.traversal.unconditionallyRefine;) t = t.parent;
		t && t.geometricError <= e.geometricError && (e.traversal.unconditionallyRefine = !0);
	}
}
function D(e, t, n = !1) {
	if (E(e, t), n ? t.markTileUsed(e) : O(e), T(e) && w(e)) {
		let r = e.children;
		for (let e = 0, i = r.length; e < i; e++) D(r[e], t, n);
	}
}
function te(e, t) {
	if (E(e, t), e.traversal.usedLastFrame && (O(e), e.traversal.wasSetActive && (e.traversal.active = !0), (!e.traversal.active || T(e)) && w(e))) {
		let n = e.children;
		for (let e = 0, r = n.length; e < r; e++) te(n[e], t);
	}
}
function O(e) {
	e.traversal.used = !0;
}
function ne(e, t) {
	return !(e.traversal.error <= t.errorTarget && !T(e) || t.maxDepth > 0 && e.internal.depth + 1 >= t.maxDepth || !w(e));
}
function re(e, t) {
	let { frameCount: n } = t, { children: r } = e;
	for (let e = 0, i = r.length; e < i; e++) {
		let i = r[e];
		S(i, n) && (i.traversal.active && (i.traversal.kicked = !0, i.traversal.active = !1), re(i, t));
	}
}
function ie(e) {
	return !T(e) && (!e.internal.hasContent || x(e.internal.loadingState));
}
function ae(e, t) {
	if (E(e, t), !e.traversal.inFrustum) return;
	let n = e.parent;
	if (n && n.refine === "ADD" && !n.internal.hasUnrenderableContent && e.geometricError > 0 && e.traversal.error * (n.geometricError / e.geometricError) <= t.errorTarget) return;
	if (!ne(e, t)) {
		O(e);
		return;
	}
	let r = !1, i = !1, a = e.children;
	for (let e = 0, n = a.length; e < n; e++) {
		let n = a[e];
		ae(n, t), r ||= S(n, t.frameCount), i ||= n.traversal.inFrustum;
	}
	if (e.refine === "REPLACE" && !i && a.length !== 0) {
		e.traversal.inFrustum = !1, t.markTileUsed(e);
		for (let e = 0, n = a.length; e < n; e++) D(a[e], t, !0);
	} else if (O(e), e.refine === "REPLACE" && r && (t.loadSiblings || t.loadAncestors)) for (let e = 0, n = a.length; e < n; e++) D(a[e], t);
}
function oe(e, t) {
	let n = t.frameCount;
	if (!S(e, n)) return;
	let r = e.children, i = !1;
	for (let e = 0, t = r.length; e < t; e++) {
		let t = r[e];
		i ||= S(t, n);
	}
	if (!i) e.traversal.isLeaf = !0;
	else {
		for (let e = 0, n = r.length; e < n; e++) oe(r[e], t);
		let i = !0;
		for (let e = 0, t = r.length; e < t; e++) {
			let t = r[e];
			if (S(t, n)) {
				let e = !T(t), n = !t.internal.hasContent || x(t.internal.loadingState);
				e && n || t.traversal.allChildrenLoaded || (i = !1);
			}
		}
		e.traversal.allChildrenLoaded = i;
	}
	let a = !0;
	for (let e = 0, n = r.length; e < n; e++) {
		let n = r[e];
		S(n, t.frameCount) && !n.traversal.allUsedChildrenProcessed && (a = !1);
	}
	e.traversal.allUsedChildrenProcessed = a && w(e);
}
function se(e, t) {
	if (!S(e, t.frameCount)) return;
	let n = e.children;
	if (e.refine === "REPLACE" && t.loadAncestors && !e.traversal.allChildrenLoaded && !T(e) && (e.traversal.isLeaf = !0), e.traversal.isLeaf) {
		if (!T(e) && (e.traversal.active = !0, w(e) && e.internal.hasContent && !x(e.internal.loadingState))) for (let e = 0, r = n.length; e < r; e++) te(n[e], t);
		return;
	}
	let r = n.length > 0;
	for (let e = 0, i = n.length; e < i; e++) {
		let i = n[e];
		se(i, t), S(i, t.frameCount) && !(i.traversal.active && ie(i)) && !i.traversal.allChildrenReady && (r = !1);
	}
	e.traversal.allChildrenReady = r, e.refine === "REPLACE" && !r && e.traversal.wasSetActive && ie(e) && (e.traversal.active = !0, re(e, t));
}
function ce(e, t) {
	E(e, t, !1);
	let n = S(e, t.frameCount);
	if (n && (e.internal.hasUnrenderableContent && (t.markTileUsed(e), t.queueTileForDownload(e)), e.refine === "ADD" && (e.traversal.active = !0), (e.traversal.active || e.traversal.kicked) && e.internal.hasContent && (t.markTileUsed(e), e.traversal.allUsedChildrenProcessed && t.queueTileForDownload(e), e.internal.loadingState !== 4 && (e.traversal.active = !1)), t.loadAncestors && e.internal.hasContent && (t.markTileUsed(e), t.queueTileForDownload(e)), e.internal.virtualChildCount > 0 && e.internal.hasContent && t.markTileUsed(e), e.traversal.visible = e.internal.hasRenderableContent && e.traversal.active && e.traversal.inFrustum && e.internal.loadingState === 4, t.stats.used++, e.traversal.inFrustum && t.stats.inFrustum++), n || C(e) && e.traversal.usedLastFrame) {
		let r = !1, i = !1;
		n ? (r = e.traversal.active, i = t.displayActiveTiles && e.traversal.active || e.traversal.visible) : E(e, t, !1), e.internal.hasRenderableContent && e.internal.loadingState === 4 ? (r && t.stats.active++, i && t.stats.visible++, e.traversal.wasSetActive !== r && t.invokeOnePlugin((t) => t.setTileActive && t.setTileActive(e, r)), e.traversal.wasSetVisible !== i && t.invokeOnePlugin((t) => t.setTileVisible && t.setTileVisible(e, i))) : e.internal.hasRenderableContent || (i = e.traversal.active && e.traversal.inFrustum, e.traversal.wasSetVisible !== i && t.invokeOnePlugin((t) => t.setEmptyTileVisible && t.setEmptyTileVisible(e, i))), e.traversal.visible = i, e.traversal.active = r;
		let a = e.children;
		for (let e = 0, n = a.length; e < n; e++) ce(a[e], t);
	}
}
function le(e, t) {
	ae(e, t), oe(e, t), se(e, t), ce(e, t);
}
// src/core/renderer/utilities/throttle.js
function ue(e) {
	let t = null;
	return () => {
		t === null && (t = i.requestAnimationFrame(() => {
			t = null, e();
		}));
	};
}
// src/core/renderer/utilities/TraversalUtils.js
var de = /* @__PURE__ */ t({
	traverseAncestors: () => fe,
	traverseSet: () => k
});
function k(e, t = null, n = null) {
	let r = [];
	for (r.push(e), r.push(null), r.push(0); r.length > 0;) {
		let e = r.pop(), i = r.pop(), a = r.pop();
		if (t && t(a, i, e)) {
			n && n(a, i, e);
			return;
		}
		let o = a.children;
		if (o) for (let t = o.length - 1; t >= 0; t--) r.push(o[t]), r.push(a), r.push(e + 1);
		n && n(a, i, e);
	}
}
function fe(e, t = null) {
	let n = e;
	for (; n;) {
		let e = n.internal.depth, r = n.parent;
		t && t(n, r, e), n = r;
	}
}
// src/core/renderer/tiles/TilesRendererBase.js
var pe = Symbol("PLUGIN_REGISTERED"), A = {
	inView: !0,
	error: 0,
	distance: 1e400
}, me = (e, t) => {
	let n = e.priority || 0, r = t.priority || 0;
	return n === r ? !e.traversal || !t.traversal ? 0 : e.traversal.used === t.traversal.used ? e.traversal.error === t.traversal.error ? e.traversal.distanceFromCamera === t.traversal.distanceFromCamera ? e.internal.depthFromRenderedParent === t.internal.depthFromRenderedParent ? 0 : e.internal.depthFromRenderedParent > t.internal.depthFromRenderedParent ? -1 : 1 : e.traversal.distanceFromCamera > t.traversal.distanceFromCamera ? -1 : 1 : e.traversal.error > t.traversal.error ? 1 : -1 : e.traversal.used ? 1 : -1 : n > r ? 1 : -1;
}, he = (e, t) => e.traversal.used === t.traversal.used ? e.traversal.inFrustum === t.traversal.inFrustum ? e.internal.hasUnrenderableContent === t.internal.hasUnrenderableContent ? e.traversal.distanceFromCamera === t.traversal.distanceFromCamera ? e.internal.depthFromRenderedParent === t.internal.depthFromRenderedParent ? 0 : e.internal.depthFromRenderedParent > t.internal.depthFromRenderedParent ? -1 : 1 : e.traversal.distanceFromCamera > t.traversal.distanceFromCamera ? -1 : 1 : e.internal.hasUnrenderableContent ? 1 : -1 : e.traversal.inFrustum ? 1 : -1 : e.traversal.used ? 1 : -1, ge = (e, t) => e.traversal.lastFrameVisited === t.traversal.lastFrameVisited ? e.internal.depthFromRenderedParent === t.internal.depthFromRenderedParent ? e.internal.loadingState === t.internal.loadingState ? e.internal.hasUnrenderableContent === t.internal.hasUnrenderableContent ? e.traversal.error === t.traversal.error ? 0 : e.traversal.error > t.traversal.error ? -1 : 1 : e.internal.hasUnrenderableContent ? -1 : 1 : e.internal.loadingState > t.internal.loadingState ? -1 : 1 : e.internal.depthFromRenderedParent > t.internal.depthFromRenderedParent ? 1 : -1 : e.traversal.lastFrameVisited > t.traversal.lastFrameVisited ? -1 : 1, j = (e, t) => {
	let n = e.priority ?? 1e400, r = t.priority ?? 1e400;
	if (n !== r) return n > r ? 1 : -1;
	if (!e.internal || !t.internal) return 0;
	let i = e.internal.renderer, a = t.internal.renderer, o = !i.loadAncestors, s = !a.loadAncestors;
	return o && s ? he(e, t) : me(e, t);
}, _e = [
	"3DTILES_bounding_volume_S2",
	"3DTILES_implicit_tiling",
	"3DTILES_metadata",
	"3DTILES_multiple_contents"
], M = new s();
M.unloadPriorityCallback = ge;
var N = new u();
N.maxJobsPerOrigin = 25, N.priorityCallback = j;
var P = new l();
P.maxJobs = 5, P.priorityCallback = j;
var F = new l();
F.maxJobs = 25, F.priorityCallback = (e, t) => {
	let n = e.parent, r = t.parent;
	return n === r ? 0 : n ? r ? j(n, r) : -1 : 1;
};
var ve = class {
	get root() {
		let e = this.rootTileset;
		return e ? e.root : null;
	}
	get loadProgress() {
		let { stats: e, isLoading: t } = this, n = e.queued + e.downloading + e.parsing, r = e.inCacheSinceLoad + +!!t;
		return r === 0 ? 1 : 1 - n / r;
	}
	get resourceTracker() {
		return this.lruCache.resourceTracker;
	}
	get downloadQueue() {
		return this._downloadQueue;
	}
	set downloadQueue(e) {
		e instanceof l ? console.warn("TilesRenderer: \"downloadQueue\" is no longer valid as a PriorityQueue. Use a DownloadPriorityQueue, instead.") : this._downloadQueue = e;
	}
	constructor(e = null) {
		this.rootLoadingState = 0, this.rootTileset = null, this.rootURL = e, this.fetchOptions = {}, this.plugins = [], this.queuedTiles = [], this.queuedTileSet = /* @__PURE__ */ new Set(), this.cachedSinceLoadComplete = /* @__PURE__ */ new Set(), this.isLoading = !1, this.processedTiles = /* @__PURE__ */ new WeakSet(), this.visibleTiles = /* @__PURE__ */ new Set(), this.activeTiles = /* @__PURE__ */ new Set(), this.usedSet = /* @__PURE__ */ new Set(), this.loadingTiles = /* @__PURE__ */ new Set(), this.lruCache = M, this.downloadQueue = N, this.parseQueue = P, this.processNodeQueue = F, this.stats = {
			inCacheSinceLoad: 0,
			inCache: 0,
			queued: 0,
			downloading: 0,
			parsing: 0,
			loaded: 0,
			failed: 0,
			inFrustum: 0,
			used: 0,
			active: 0,
			visible: 0,
			refused: 0,
			tilesProcessed: 0
		}, this.frameCount = 0, this._dispatchNeedsUpdateEvent = ue(() => {
			this.dispatchEvent({ type: "needs-update" });
		}), this.errorTarget = 16, this.errorFalloff = 0, this.errorFalloffDensity = 2e-4, this.displayActiveTiles = !1, this.maxDepth = 1e400, this.loadSiblings = !0, this.loadAncestors = !0, this.maxTilesProcessed = 250;
	}
	registerPlugin(e) {
		if (e[pe] === !0) throw Error("TilesRendererBase: A plugin can only be registered to a single tileset");
		let t = this.plugins, n = e.priority || 0, r = t.length;
		for (let e = 0; e < t.length; e++) if ((t[e].priority || 0) > n) {
			r = e;
			break;
		}
		e.calculateBytesUsed && console.warn("TilesRenderer: Plugin \"calculateBytesUsed\" is deprecated and no longer called. Track memory with \"resourceTracker\", instead."), t.splice(r, 0, e), e[pe] = !0, e.init && e.init(this);
	}
	unregisterPlugin(e) {
		let t = this.plugins;
		if (typeof e == "string" && (e = this.getPluginByName(e)), t.includes(e)) {
			let n = t.indexOf(e);
			return t.splice(n, 1), e.dispose && e.dispose(), !0;
		}
		return !1;
	}
	getPluginByName(e) {
		return this.plugins.find((t) => t.name === e) || null;
	}
	invokeOnePlugin(e) {
		let t = [...this.plugins, this];
		for (let n = 0; n < t.length; n++) {
			let r = e(t[n]);
			if (r) return r;
		}
		return null;
	}
	invokeAllPlugins(e) {
		let t = [...this.plugins, this], n = [];
		for (let r = 0; r < t.length; r++) {
			let i = e(t[r]);
			i && n.push(i);
		}
		return n.length === 0 ? null : Promise.all(n);
	}
	traverse(e, t, n = !0) {
		this.root && k(this.root, (t, ...r) => (n && this.ensureChildrenArePreprocessed(t, !0), e ? e(t, ...r) : !1), t);
	}
	getAttributions(e = []) {
		return this.invokeAllPlugins((t) => t !== this && t.getAttributions && t.getAttributions(e)), e;
	}
	update() {
		let { lruCache: e, usedSet: t, stats: n, root: r, downloadQueue: i, parseQueue: a, processNodeQueue: o, queuedTiles: s, queuedTileSet: c } = this;
		if (this.rootLoadingState === 0 && (this.rootLoadingState = 2, this.invokeOnePlugin((e) => e.loadRootTileset && e.loadRootTileset()).then((e) => {
			let t = this.rootURL;
			t !== null && this.invokeAllPlugins((e) => t = e.preprocessURL ? e.preprocessURL(t, null) : t), this.rootLoadingState = 4, this.rootTileset = e, this.dispatchEvent({ type: "needs-update" }), this.dispatchEvent({
				type: "load-tileset",
				tileset: e,
				url: t
			}), this.dispatchEvent({
				type: "load-root-tileset",
				tileset: e,
				url: t
			});
		}).catch((e) => {
			this.rootLoadingState = -1, console.error(e), this.rootTileset = null, this.dispatchEvent({
				type: "load-error",
				tile: null,
				error: e,
				url: this.rootURL
			});
		})), !r) return;
		let l = null;
		if (this.invokeAllPlugins((e) => {
			if (e.doTilesNeedUpdate) {
				let t = e.doTilesNeedUpdate();
				l = l === null ? t : !!(l || t);
			}
		}), l === !1) {
			this.dispatchEvent({ type: "update-before" }), this.dispatchEvent({ type: "update-after" });
			return;
		}
		this.dispatchEvent({ type: "update-before" }), n.inFrustum = 0, n.used = 0, n.active = 0, n.visible = 0, n.refused = 0, n.tilesProcessed = 0, this.frameCount++, t.forEach((t) => e.markUnused(t)), t.clear(), this.prepareForTraversal(), le(r, this), this.removeUnusedPendingTiles(), s.sort(e.unloadPriorityCallback);
		let u = 0, d = s.length;
		for (; u < d && !e.isFull(); u++) this.requestTileContents(s[u]);
		n.refused += s.length - u, s.length = 0, c.clear(), e.scheduleUnload(), (i.running || a.running || o.running) === !1 && this.isLoading === !0 && (this.cachedSinceLoadComplete.clear(), n.inCacheSinceLoad = 0, this.dispatchEvent({ type: "tiles-load-end" }), this.isLoading = !1), this.dispatchEvent({ type: "update-after" });
	}
	resetFailedTiles() {
		this.rootLoadingState === -1 && (this.rootLoadingState = 0);
		let e = this.stats;
		e.failed !== 0 && (this.traverse((e) => {
			e.internal.loadingState === -1 && (e.internal.loadingState = 0);
		}, null, !1), e.failed = 0);
	}
	calculateTileViewErrorWithPlugin(e, t) {
		this.calculateTileViewError(e, t);
		let { errorFalloff: n, errorFalloffDensity: r } = this;
		if (n > 0 && Number.isFinite(t.distanceFromCamera)) {
			let e = t.distanceFromCamera * r;
			t.error -= n * (1 - Math.exp(-e * e));
		}
		let i = null, a = 0, o = 1e400;
		this.invokeAllPlugins((t) => {
			t !== this && t.calculateTileViewError && (A.inView = !0, A.error = 0, A.distance = 1e400, t.calculateTileViewError(e, A) && (i === null && (i = !0), i &&= A.inView, A.inView && (o = Math.min(o, A.distance), a = Math.max(a, A.error))));
		}), t.inView && i !== !1 ? (t.error = Math.max(t.error, a), t.distanceFromCamera = Math.min(t.distanceFromCamera, o)) : i ? (t.inView = !0, t.error = a, t.distanceFromCamera = o) : t.inView = !1;
	}
	dispose() {
		[...this.plugins].forEach((e) => {
			this.unregisterPlugin(e);
		});
		let e = this.lruCache, t = [];
		this.traverse((e) => (t.push(e), !1), null, !1);
		for (let n = 0, r = t.length; n < r; n++) e.remove(t[n]);
		this.stats = {
			queued: 0,
			parsing: 0,
			downloading: 0,
			failed: 0,
			inFrustum: 0,
			traversed: 0,
			used: 0,
			active: 0,
			visible: 0
		}, this.frameCount = 0, this.loadingTiles.clear();
	}
	dispatchEvent(e) {}
	addEventListener(e, t) {}
	removeEventListener(e, t) {}
	parseTile(e, t, n) {
		return null;
	}
	prepareForTraversal() {}
	disposeTile(e) {
		e.traversal.visible && (e.internal.hasRenderableContent ? this.invokeOnePlugin((t) => t.setTileVisible && t.setTileVisible(e, !1)) : this.invokeOnePlugin((t) => t.setEmptyTileVisible && t.setEmptyTileVisible(e, !1)), e.traversal.visible = !1), e.traversal.active && e.internal.hasRenderableContent && this.invokeOnePlugin((t) => t.setTileActive && t.setTileActive(e, !1)), e.traversal.active = !1;
		let { scene: t } = e.engineData;
		t && this.dispatchEvent({
			type: "dispose-model",
			scene: t,
			tile: e
		}), e.internal.loadingState === 4 && (e.internal.bytesUsed = this.resourceTracker.getBytes(e)), this.resourceTracker.releaseAll(e);
	}
	preprocessNode(e, t, n = null) {
		if (this.processedTiles.add(e), this.stats.tilesProcessed++, e.content && (!("uri" in e.content) && "url" in e.content && (e.content.uri = e.content.url, delete e.content.url), e.content.boundingVolume && !("box" in e.content.boundingVolume || "sphere" in e.content.boundingVolume || "region" in e.content.boundingVolume) && delete e.content.boundingVolume), e.parent = n, e.children = e.children || [], e.internal = {
			hasContent: !1,
			hasRenderableContent: !1,
			hasUnrenderableContent: !1,
			loadingState: 0,
			basePath: t,
			depth: -1,
			depthFromRenderedParent: -1,
			isVirtual: !1,
			virtualChildCount: 0,
			renderer: this,
			bytesUsed: 0,
			tileset: null,
			...e.internal
		}, e.content?.uri) {
			let t = r(e.content.uri), n = !!(t && /json$/.test(t));
			e.internal.hasContent = !0, e.internal.hasUnrenderableContent = n, e.internal.hasRenderableContent = !n;
		} else e.internal.hasContent = !1, e.internal.hasUnrenderableContent = !1, e.internal.hasRenderableContent = !1;
		n ? (e.internal.depth = n.internal.depth + 1, e.internal.depthFromRenderedParent = n.internal.depthFromRenderedParent + +!!e.internal.hasRenderableContent) : (e.internal.depth = 0, e.internal.depthFromRenderedParent = +!!e.internal.hasRenderableContent), e.traversal = {
			distanceFromCamera: 1e400,
			error: 1e400,
			inFrustum: !1,
			wasInFrustum: !1,
			isLeaf: !1,
			used: !1,
			usedLastFrame: !1,
			visible: !1,
			wasSetVisible: !1,
			active: !1,
			wasSetActive: !1,
			allChildrenReady: !1,
			allChildrenLoaded: !1,
			kicked: !1,
			allUsedChildrenProcessed: !1,
			lastFrameVisited: -1
		}, e.refine = n === null ? e.refine || "REPLACE" : e.refine || n.refine, e.engineData = {
			scene: null,
			metadata: null,
			boundingVolume: null
		}, Object.defineProperty(e, "cached", {
			get() {
				return console.warn("TilesRenderer: \"tile.cached\" field has been renamed to \"tile.engineData\"."), this.engineData;
			},
			enumerable: !1,
			configurable: !0
		}), this.invokeAllPlugins((r) => {
			r !== this && r.preprocessNode && r.preprocessNode(e, t, n);
		}), e.implicitTiling && !this.getPluginByName("IMPLICIT_TILING_PLUGIN") && console.warn("TilesRenderer: Implicit tiling requires the ImplicitTilingPlugin."), e.contents && console.warn("TilesRenderer: Multiple tile contents are not supported.");
	}
	setTileActive(e, t) {
		t ? this.activeTiles.add(e) : this.activeTiles.delete(e);
	}
	setTileVisible(e, t) {
		t ? this.visibleTiles.add(e) : this.visibleTiles.delete(e), this.dispatchEvent({
			type: "tile-visibility-change",
			scene: e.engineData.scene,
			tile: e,
			visible: t
		});
	}
	calculateTileViewError(e, t) {}
	removeUnusedPendingTiles() {
		let { lruCache: e, loadingTiles: t } = this, n = [];
		for (let r of t) !e.isUsed(r) && r.internal.loadingState === 1 && n.push(r);
		for (let t = 0; t < n.length; t++) e.remove(n[t]);
	}
	queueTileForDownload(e) {
		let { queuedTileSet: t } = this;
		e.internal.loadingState !== 0 || t.has(e) || (t.add(e), this.lruCache.isFull() ? this.stats.refused++ : this.queuedTiles.push(e));
	}
	markTileUsed(e) {
		this.usedSet.add(e), this.lruCache.markUsed(e);
	}
	fetchData(e, t) {
		return fetch(e, t);
	}
	ensureChildrenArePreprocessed(e, t = this.stats.tilesProcessed < this.maxTilesProcessed) {
		let n = e.children;
		if (n.length === 0 || n[n.length - 1].traversal) return;
		let r = (t) => {
			for (let n = 0, r = t.length; n < r; n++) {
				let r = t[n];
				r && !r.traversal && this.preprocessNode(r, e.internal.basePath, e);
			}
		};
		t ? (this.processNodeQueue.remove(e), r(n)) : this.processNodeQueue.has(e) || this.processNodeQueue.add(e, (e) => {
			r(e.children), this._dispatchNeedsUpdateEvent();
		});
	}
	getBytesUsed(e) {
		return console.warn("TilesRenderer: \"getBytesUsed\" is deprecated. Use \"resourceTracker.getBytes\", instead."), this.resourceTracker.getBytes(e);
	}
	calculateBytesUsed(e) {
		return console.warn("TilesRenderer: \"calculateBytesUsed\" is deprecated. Use \"resourceTracker.getBytes\", instead."), this.resourceTracker.getBytes(e);
	}
	recalculateBytesUsed(e = null) {
		console.warn("TilesRenderer: \"recalculateBytesUsed\" is deprecated and does nothing. Memory is read from \"resourceTracker\", instead.");
	}
	async preprocessTileset(e, t, n = null) {
		let [r] = e.asset.version.split(".").map((e) => parseInt(e));
		console.assert(r <= 1, "TilesRenderer: asset.version is expected to be a 1.x or a compatible version."), (e.schema || e.schemaUri || e.metadata || e.groups || e.statistics) && !this.getPluginByName("TILESET_METADATA_PLUGIN") && console.warn("TilesRenderer: Tileset metadata requires the TilesetMetadataPlugin.");
		let i = e.extensionsUsed || [];
		for (let e = 0, t = i.length; e < t; e++) _e.includes(i[e]) && console.warn(`TilesRenderer: The "${i[e]}" extension is not supported.`);
		e.root.internal = {
			...e.root.internal,
			tileset: e
		};
		let a = new URL(t, window.location.href).toString().replace(/\/[^/]*$/, "");
		this.preprocessNode(e.root, a, n), await this.invokeAllPlugins((r) => r !== this && r.preprocessTileset && r.preprocessTileset(e, t, n));
	}
	loadRootTileset() {
		let e = this.rootURL;
		return this.invokeAllPlugins((t) => e = t.preprocessURL ? t.preprocessURL(e, null) : e), this.invokeOnePlugin((t) => t.fetchData && t.fetchData(e, this.fetchOptions)).then((t) => {
			if (!(t instanceof Response)) return t;
			if (t.ok) return t.json();
			throw Error(`TilesRenderer: Failed to load tileset "${e}" with status ${t.status} : ${t.statusText}`);
		}).then((t) => this.preprocessTileset(t, e).then(() => t));
	}
	requestTileContents(e) {
		if (e.internal.loadingState !== 0) return;
		let t = !1, n = null, i = new URL(e.content.uri, e.internal.basePath + "/").toString();
		this.invokeAllPlugins((t) => i = t.preprocessURL ? t.preprocessURL(i, e) : i);
		let a = this.stats, o = this.lruCache, s = this.downloadQueue, c = this.parseQueue, l = this.loadingTiles, u = r(i), d = new AbortController(), f = d.signal;
		if (!o.add(e, (n) => {
			d.abort(), t ? n.children.length = 0 : this.invokeAllPlugins((e) => {
				e.disposeTile && e.disposeTile(n);
			}), a.inCache--, this.cachedSinceLoadComplete.has(e) && (this.cachedSinceLoadComplete.delete(e), a.inCacheSinceLoad--), n.internal.loadingState === 1 ? a.queued-- : n.internal.loadingState === 2 ? a.downloading-- : n.internal.loadingState === 3 ? a.parsing-- : n.internal.loadingState === 4 && a.loaded--, n.internal.loadingState = 0, c.remove(n), s.remove(n), l.delete(n);
		})) return;
		this.isLoading || (this.isLoading = !0, this.dispatchEvent({ type: "tiles-load-start" }));
		let { resourceTracker: p } = this, m = {}, h = e.internal.bytesUsed;
		return h > 0 && p.track(e, m, {
			label: "reserved",
			bytes: h
		}), this.cachedSinceLoadComplete.add(e), a.inCacheSinceLoad++, a.inCache++, a.queued++, e.internal.loadingState = 1, l.add(e), s.add(i, e, (t) => {
			if (f.aborted) return Promise.resolve();
			e.internal.loadingState = 2, a.downloading++, a.queued--;
			let n = this.invokeOnePlugin((e) => e.fetchData && e.fetchData(i, {
				...this.fetchOptions,
				signal: f
			}));
			return this.dispatchEvent({
				type: "tile-download-start",
				tile: e,
				url: i,
				get uri() {
					return console.warn("tile-download-start event: \"uri\" has been renamed to \"url\"."), this.url;
				}
			}), n;
		}).then((e) => {
			if (!f.aborted) {
				if (!(e instanceof Response)) return e;
				if (e.ok) return u === "json" ? e.json() : e.arrayBuffer();
				throw Error(`Failed to load model with error code ${e.status}`);
			}
		}).then((r) => {
			if (!f.aborted) return a.downloading--, a.parsing++, e.internal.loadingState = 3, c.add(e, (a) => f.aborted ? Promise.resolve() : u === "json" && r.root ? this.preprocessTileset(r, i, e).then(() => {
				f.aborted || (e.children.push(r.root), n = r, t = !0);
			}) : this.invokeOnePlugin((e) => e.parseTile && e.parseTile(r, a, u, i, f)));
		}).then(() => {
			f.aborted || (a.parsing--, a.loaded++, e.internal.loadingState = 4, l.delete(e), o.setLoaded(e, !0), p.release(e, m), h === 0 && p.getBytes(e) > 0 && o.isFull() ? o.remove(e) : (this.dispatchEvent({ type: "needs-update" }), t && this.dispatchEvent({
				type: "load-tileset",
				tileset: n,
				url: i
			}), e.engineData.scene && this.dispatchEvent({
				type: "load-model",
				scene: e.engineData.scene,
				tile: e,
				url: i
			})));
		}).catch((t) => {
			f.aborted || (t.name === "AbortError" ? o.remove(e) : (c.remove(e), s.remove(e), e.internal.loadingState === 1 ? a.queued-- : e.internal.loadingState === 2 ? a.downloading-- : e.internal.loadingState === 3 ? a.parsing-- : e.internal.loadingState === 4 && a.loaded--, a.failed++, console.error(`TilesRenderer : Failed to load tile at url "${e.content.uri}".`), console.error(t), e.internal.loadingState = -1, l.delete(e), o.setLoaded(e, !0), p.release(e, m), this.dispatchEvent({
				type: "load-error",
				tile: e,
				error: t,
				url: i
			})));
		});
	}
}, ye = /* @__PURE__ */ t({
	arrayToString: () => L,
	getWorkingPath: () => R,
	readMagicBytes: () => I
});
function I(e) {
	if (e === null || e.byteLength < 4) return "";
	let t;
	if (t = e instanceof DataView ? e : new DataView(e), String.fromCharCode(t.getUint8(0)) === "{") return null;
	let n = "";
	for (let e = 0; e < 4; e++) n += String.fromCharCode(t.getUint8(e));
	return n;
}
var be = new TextDecoder();
function L(e) {
	return be.decode(e);
}
function R(e) {
	return e.replace(/[\\/][^\\/]+$/, "") + "/";
}
// src/core/renderer/loaders/LoaderBase.js
var z = class {
	constructor() {
		this.fetchOptions = {}, this.workingPath = "";
	}
	loadAsync(e) {
		return fetch(e, this.fetchOptions).then((t) => {
			if (!t.ok) throw Error(`Failed to load file "${e}" with status ${t.status} : ${t.statusText}`);
			return t.arrayBuffer();
		}).then((t) => (this.workingPath === "" && (this.workingPath = R(e)), this.parse(t)));
	}
	resolveExternalURL(e) {
		return new URL(e, this.workingPath).href;
	}
	parse(e) {
		throw Error("LoaderBase: Parse not implemented.");
	}
};
// src/core/renderer/utilities/FeatureTable.js
function B(e, t, n, r, i, a) {
	let o;
	switch (r) {
		case "SCALAR":
			o = 1;
			break;
		case "VEC2":
			o = 2;
			break;
		case "VEC3":
			o = 3;
			break;
		case "VEC4":
			o = 4;
			break;
		default: throw Error(`FeatureTable : Feature type not provided for "${a}".`);
	}
	let s, c = n * o;
	switch (i) {
		case "BYTE":
			s = new Int8Array(e, t, c);
			break;
		case "UNSIGNED_BYTE":
			s = new Uint8Array(e, t, c);
			break;
		case "SHORT":
			s = new Int16Array(e, t, c);
			break;
		case "UNSIGNED_SHORT":
			s = new Uint16Array(e, t, c);
			break;
		case "INT":
			s = new Int32Array(e, t, c);
			break;
		case "UNSIGNED_INT":
			s = new Uint32Array(e, t, c);
			break;
		case "FLOAT":
			s = new Float32Array(e, t, c);
			break;
		case "DOUBLE":
			s = new Float64Array(e, t, c);
			break;
		default: throw Error(`FeatureTable : Feature component type not provided for "${a}".`);
	}
	return s;
}
var V = class {
	constructor(e, t, n, r) {
		this.buffer = e, this.binOffset = t + n, this.binLength = r;
		let i = null;
		if (n !== 0) {
			let r = new Uint8Array(e, t, n);
			i = JSON.parse(L(r));
		} else i = {};
		this.header = i;
	}
	getKeys() {
		return Object.keys(this.header).filter((e) => e !== "extensions");
	}
	getData(e, t, n = null, r = null) {
		let i = this.header;
		if (!(e in i)) return null;
		let a = i[e];
		if (!(a instanceof Object) || Array.isArray(a)) return a;
		{
			let { buffer: i, binOffset: o, binLength: s } = this, c = a.byteOffset || 0, l = a.type || r, u = a.componentType || n;
			if ("type" in a && r && a.type !== r) throw Error("FeatureTable: Specified type does not match expected type.");
			let d = o + c, f = B(i, d, t, l, u, e);
			if (d + f.byteLength > o + s) throw Error("FeatureTable: Feature data read outside binary body length.");
			return f;
		}
	}
	getBuffer(e, t) {
		let { buffer: n, binOffset: r } = this;
		return n.slice(r + e, r + e + t);
	}
}, xe = class {
	constructor(e) {
		this.batchTable = e;
		let t = e.header.extensions["3DTILES_batch_table_hierarchy"];
		this.classes = t.classes;
		for (let e of this.classes) {
			let t = e.instances;
			for (let n in t) e.instances[n] = this._parseProperty(t[n], e.length, n);
		}
		if (this.instancesLength = t.instancesLength, this.classIds = this._parseProperty(t.classIds, this.instancesLength, "classIds"), this.parentCounts = t.parentCounts ? this._parseProperty(t.parentCounts, this.instancesLength, "parentCounts") : Array(this.instancesLength).fill(1), t.parentIds) {
			let e = this.parentCounts.reduce((e, t) => e + t, 0);
			this.parentIds = this._parseProperty(t.parentIds, e, "parentIds");
		} else this.parentIds = null;
		this.instancesIds = [];
		let n = {};
		for (let e of this.classIds) n[e] = n[e] ?? 0, this.instancesIds.push(n[e]), n[e]++;
	}
	_parseProperty(e, t, n) {
		if (Array.isArray(e)) return e;
		{
			let { buffer: r, binOffset: i } = this.batchTable, a = e.byteOffset, o = e.componentType || "UNSIGNED_SHORT";
			return B(r, i + a, t, "SCALAR", o, n);
		}
	}
	getDataFromId(e, t = Object.create(null)) {
		let n = this.parentCounts[e];
		if (this.parentIds && n > 0) {
			let r = 0;
			for (let t = 0; t < e; t++) r += this.parentCounts[t];
			for (let i = 0; i < n; i++) {
				let n = this.parentIds[r + i];
				n !== e && this.getDataFromId(n, t);
			}
		}
		let r = this.classIds[e], i = this.classes[r].instances, a = this.classes[r].name, o = this.instancesIds[e];
		for (let e in i) t[a] = t[a] || Object.create(null), t[a][e] = i[e][o];
		return t;
	}
}, H = class extends V {
	constructor(e, t, n, r, i) {
		super(e, n, r, i), this.count = t, this.extensions = {};
		let a = this.header.extensions;
		a && a["3DTILES_batch_table_hierarchy"] && (this.extensions["3DTILES_batch_table_hierarchy"] = new xe(this));
	}
	getDataFromId(e, t = Object.create(null)) {
		if (e < 0 || e >= this.count) throw Error(`BatchTable: id value "${e}" out of bounds for "${this.count}" features number.`);
		for (let n of this.getKeys()) {
			let r = super.getData(n, this.count), i = ArrayBuffer.isView(r) ? r.length / this.count : 1;
			if (i === 1) t[n] = r[e];
			else {
				let a = e * i;
				t[n] = Array.from(r.subarray(a, a + i));
			}
		}
		for (let n in this.extensions) {
			let r = this.extensions[n];
			r.getDataFromId instanceof Function && (t[n] = t[n] || Object.create(null), r.getDataFromId(e, t[n]));
		}
		return t;
	}
	getPropertyArray(e) {
		return super.getData(e, this.count);
	}
}, Se = class extends z {
	parse(e) {
		let t = new DataView(e), n = I(t);
		console.assert(n === "b3dm");
		let r = t.getUint32(4, !0);
		console.assert(r === 1);
		let i = t.getUint32(8, !0);
		console.assert(i === e.byteLength);
		let a = t.getUint32(12, !0), o = t.getUint32(16, !0), s = t.getUint32(20, !0), c = t.getUint32(24, !0), l = new V(e.slice(28, 28 + a + o), 0, a, o), u = 28 + a + o, d = new H(e.slice(u, u + s + c), l.getData("BATCH_LENGTH"), 0, s, c), f = u + s + c;
		return {
			version: r,
			featureTable: l,
			batchTable: d,
			glbBytes: new Uint8Array(e, f, i - f)
		};
	}
}, Ce = class extends z {
	parse(e) {
		let t = new DataView(e), n = I(t);
		console.assert(n === "i3dm");
		let r = t.getUint32(4, !0);
		console.assert(r === 1);
		let i = t.getUint32(8, !0);
		console.assert(i === e.byteLength);
		let a = t.getUint32(12, !0), o = t.getUint32(16, !0), s = t.getUint32(20, !0), c = t.getUint32(24, !0), l = t.getUint32(28, !0), u = new V(e.slice(32, 32 + a + o), 0, a, o), d = 32 + a + o, f = new H(e.slice(d, d + s + c), u.getData("INSTANCES_LENGTH"), 0, s, c), p = d + s + c, m = new Uint8Array(e, p, i - p), h = null, g = null, _ = null;
		if (l) h = m, g = Promise.resolve();
		else {
			let e = this.resolveExternalURL(L(m));
			_ = R(e), g = fetch(e, this.fetchOptions).then((t) => {
				if (!t.ok) throw Error(`I3DMLoaderBase : Failed to load file "${e}" with status ${t.status} : ${t.statusText}`);
				return t.arrayBuffer();
			}).then((e) => {
				h = new Uint8Array(e);
			});
		}
		return g.then(() => ({
			version: r,
			featureTable: u,
			batchTable: f,
			glbBytes: h,
			gltfWorkingPath: _
		}));
	}
}, we = class extends z {
	parse(e) {
		let t = new DataView(e), n = I(t);
		console.assert(n === "pnts");
		let r = t.getUint32(4, !0);
		console.assert(r === 1);
		let i = t.getUint32(8, !0);
		console.assert(i === e.byteLength);
		let a = t.getUint32(12, !0), o = t.getUint32(16, !0), s = t.getUint32(20, !0), c = t.getUint32(24, !0), l = new V(e.slice(28, 28 + a + o), 0, a, o), u = 28 + a + o, d = new H(e.slice(u, u + s + c), l.getData("BATCH_LENGTH") || l.getData("POINTS_LENGTH"), 0, s, c);
		return Promise.resolve({
			version: r,
			featureTable: l,
			batchTable: d
		});
	}
}, Te = class extends z {
	parse(e) {
		let t = new DataView(e), n = I(t);
		console.assert(n === "cmpt", "CMPTLoader: The magic bytes equal \"cmpt\".");
		let r = t.getUint32(4, !0);
		console.assert(r === 1, "CMPTLoader: The version listed in the header is \"1\".");
		let i = t.getUint32(8, !0);
		console.assert(i === e.byteLength, "CMPTLoader: The contents buffer length listed in the header matches the file.");
		let a = t.getUint32(12, !0), o = [], s = 16;
		for (let t = 0; t < a; t++) {
			let t = new DataView(e, s, 12), n = I(t), r = t.getUint32(4, !0), i = t.getUint32(8, !0), a = new Uint8Array(e, s, i);
			o.push({
				type: n,
				buffer: a,
				version: r
			}), s += i;
		}
		return {
			version: r,
			tiles: o
		};
	}
}, Ee = /* @__PURE__ */ t({ regionToBox: () => $ }), U = Math.PI, De = U / 2, W = [
	0,
	0,
	0
], G = [
	0,
	0,
	0
], Oe = [
	0,
	0,
	0
], K = [
	0,
	0,
	0
], q = [
	0,
	0,
	0
], J = [
	0,
	0,
	0
], ke = [
	0,
	0,
	0
], Ae = [
	0,
	0,
	0
];
function Y(e, t) {
	return e[0] * t[0] + e[1] * t[1] + e[2] * t[2];
}
function X(e, t, n) {
	let r = e[1] * t[2] - e[2] * t[1], i = e[2] * t[0] - e[0] * t[2], a = e[0] * t[1] - e[1] * t[0];
	return n[0] = r, n[1] = i, n[2] = a, n;
}
function Z(e) {
	let t = Math.sqrt(Y(e, e));
	return t > 0 && (e[0] /= t, e[1] /= t, e[2] /= t), e;
}
function je(e, t, n) {
	let r = Math.cos(e);
	return n[0] = r * Math.cos(t), n[1] = r * Math.sin(t), n[2] = Math.sin(e), Z(n);
}
function Me(e, t, n, r, i) {
	je(t, n, W);
	let a = W[0] * e[0] ** 2, o = W[1] * e[1] ** 2, s = W[2] * e[2] ** 2, c = Math.sqrt(W[0] * a + W[1] * o + W[2] * s);
	return i[0] = a / c + W[0] * r, i[1] = o / c + W[1] * r, i[2] = s / c + W[2] * r, i;
}
function Q(e, t, n, r, i) {
	return Me(e, t, n, r, G), i[0] = Y(G, K), i[1] = Y(G, q), i[2] = Y(G, J), i;
}
function $(e, t, n = Array(12)) {
	t[0] !== t[1] && console.warn("regionToBox: Triaxial ellipsoids are not supported.");
	let [r, i, a, o, s, c] = e, l = (i + o) * .5, u = (r + a) * .5, d = i > 0, f = o < 0, p;
	p = d ? i : f ? o : 0;
	let m = ke, h = Ae, g = Oe;
	a - r <= U ? (je(l, u, J), q[0] = 0, q[1] = 0, q[2] = 1, Z(X(q, J, K)), Z(X(J, K, q)), Q(t, p, r, c, g), h[0] = Math.abs(g[0]), m[0] = -h[0], Q(t, o, r, c, g), h[1] = g[1], Q(t, o, u, c, g), h[1] = Math.max(g[1], h[1]), Q(t, i, r, c, g), m[1] = g[1], Q(t, i, u, c, g), m[1] = Math.min(g[1], m[1]), Q(t, l, u, c, g), h[2] = g[2], Q(t, i, r, s, g), m[2] = g[2], Q(t, o, r, s, g), m[2] = Math.min(g[2], m[2])) : (Me(t, p, u, c, J), J[2] = 0, Math.sqrt(Y(J, J)) < 1e-10 ? (J[0] = 1, J[1] = 0, J[2] = 0) : Z(J), q[0] = 0, q[1] = 0, q[2] = 1, Z(X(J, q, K)), Q(t, p, u + De, c, g), h[0] = Math.abs(g[0]), m[0] = -h[0], Q(t, o, 0, f ? s : c, g), h[1] = g[1], Q(t, i, 0, d ? s : c, g), m[1] = g[1], Q(t, p, u, c, g), h[2] = g[2], Q(t, p, a, c, g), m[2] = g[2]);
	let _ = [
		K,
		q,
		J
	];
	n[0] = 0, n[1] = 0, n[2] = 0;
	for (let e = 0; e < 3; e++) {
		let t = _[e], r = (m[e] + h[e]) * .5, i = (h[e] - m[e]) * .5 * 1.0000000000001;
		for (let a = 0; a < 3; a++) n[a] += t[a] * r, n[3 + e * 3 + a] = t[a] * i;
	}
	return n;
}
export { v as A, n as B, k as C, h as D, m as E, l as F, s as I, a as L, ee as M, _ as N, p as O, u as P, i as R, fe as S, g as T, t as V, F as _, Ce as a, j as b, V as c, ye as d, L as f, M as g, N as h, we as i, y as j, f as k, B as l, I as m, $ as n, Se as o, R as p, Te as r, H as s, Ee as t, z as u, P as v, d as w, de as x, ve as y, r as z };

//# sourceMappingURL=renderer-DeFihliu.js.map