// ページ側の世界（MAIN world）で、ページのコードより先に動く。
// 直前に読み込まれた flags/*.js が「どの加工を外すか」を渡してくる。
// 着想: https://github.com/joeywatts/disable-autogain-control-extension (MIT, Joseph Watts)
(() => {
  const cut = window.__rawMicFlags || {};
  delete window.__rawMicFlags;
  const KEY = Symbol.for('raw-mic');
  if (window[KEY]) return;
  const state = { cut, last: null };
  Object.defineProperty(window, KEY, { value: state });

  const off = {};
  if (cut.ec) off.echoCancellation = false;
  if (cut.ns) { off.noiseSuppression = false; off.voiceIsolation = false; }
  if (cut.agc) off.autoGainControl = false;
  // ページが渡した指定は書き換えず、写しを作って返す
  const rewriteAudio = a => {
    const src = a && typeof a === 'object' ? a : {};
    if (src.mandatory || src.optional) { // Chromeの旧形式。加工の指定はもう効かないので新形式へ直す
      const old = Object.assign({}, ...(src.optional || []), src.mandatory);
      if (old.chromeMediaSource) return a; // 画面・タブの音の取り込みは対象外
      return { ...(old.sourceId ? { deviceId: old.sourceId } : {}), ...off };
    }
    const out = { ...src, ...off };
    if (Array.isArray(src.advanced)) {
      out.advanced = src.advanced
        .map(o => Object.fromEntries(Object.entries(o).filter(([k]) => !(k in off))))
        .filter(o => Object.keys(o).length);
    }
    return out;
  };
  const rewriteRequest = c => (c && c.audio ? { ...c, audio: rewriteAudio(c.audio) } : c);
  const wantsStereo = c => {
    const n = c?.audio?.channelCount;
    return (typeof n === 'object' && n ? Math.max(n.exact || 0, n.ideal || 0, n.min || 0) : n || 0) > 1;
  };

  const remember = stream => {
    try {
      const t = stream.getAudioTracks()[0];
      if (t) {
        const s = t.getSettings();
        state.last = {
          label: t.label, at: Date.now(),
          ec: s.echoCancellation, ns: s.noiseSuppression, agc: s.autoGainControl,
        };
      }
    } catch {}
    return stream;
  };

  // 加工を外すと、Chromeは channelCount:1 を無視して2chのまま渡す。オーディオIFの
  // 入力1だけにマイクがあると左耳からしか鳴らないため、ここで1つにまとめる。
  const toMono = async stream => {
    const src = stream.getAudioTracks()[0];
    if (!src || !((src.getSettings().channelCount || 1) > 1)) return stream;
    let ctx;
    try {
      ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: src.getSettings().sampleRate });
      await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 300))]);
      if (ctx.state !== 'running') throw new Error('suspended');
      const split = ctx.createChannelSplitter(2);
      const mix = ctx.createGain();
      mix.channelCount = 1; mix.channelCountMode = 'explicit';
      const dest = new MediaStreamAudioDestinationNode(ctx, { channelCount: 1 });
      const input = ctx.createMediaStreamSource(new MediaStream([src]));
      input.connect(split);
      const meters = [0, 1].map(i => {
        const m = ctx.createAnalyser(); m.fftSize = 2048;
        split.connect(m, i); split.connect(mix, i); return m;
      });
      mix.connect(dest);
      // 片方だけに声があれば足し算のまま。両方にあれば2倍になるので半分へ下げる
      const buf = new Float32Array(2048);
      const power = m => { m.getFloatTimeDomainData(buf); let p = 0; for (const v of buf) p += v * v; return p / buf.length; };
      const timer = setInterval(() => {
        const [hi, lo] = meters.map(power).sort((x, y) => y - x);
        if (hi < 1e-6) return; // -60dB未満は無音とみなして待つ
        if (lo > hi / 16) mix.gain.setTargetAtTime(0.5, ctx.currentTime, 0.01);
        clearInterval(timer);
      }, 50);

      let users = 0;
      const live = new Set();
      const release = () => { clearInterval(timer); input.disconnect(); src.stop(); ctx.close().catch(() => {}); };
      // サイトからは元のマイクと同じに見えるようにする
      const dress = t => {
        users++; live.add(t);
        let done = false;
        const stop = t.stop.bind(t), clone = t.clone.bind(t);
        const def = (k, v) => Object.defineProperty(t, k, { configurable: true, ...v });
        def('label', { get: () => src.label });
        def('getSettings', { value: () => ({ ...src.getSettings(), channelCount: 1 }) });
        def('getConstraints', { value: () => src.getConstraints() });
        def('getCapabilities', { value: () => src.getCapabilities() });
        def('applyConstraints', { value: c => src.applyConstraints(c) });
        def('clone', { value: () => { const n = clone(); n.enabled = t.enabled; return done ? n : dress(n); } });
        def('stop', { value: () => { stop(); if (!done) { done = true; live.delete(t); if (!--users) release(); } } });
        return t;
      };
      src.addEventListener('ended', () => { // マイクが抜かれたとき
        for (const t of [...live]) { t.stop(); t.dispatchEvent(new Event('ended')); }
      });
      const build = tracks => {
        const s = new MediaStream(tracks);
        Object.defineProperty(s, 'clone', { configurable: true, value: () => build(s.getTracks().map(t => t.clone())) });
        return s;
      };
      return build([dress(dest.stream.getAudioTracks()[0]), ...stream.getVideoTracks()]);
    } catch {
      ctx?.close().catch(() => {});
      return stream; // まとめられないときは、加工なしの音をそのまま渡す
    }
  };
  const finish = (stream, c) => {
    remember(stream);
    return c?.audio && !wantsStereo(c) ? toMono(stream) : stream;
  };

  const wrap = (proto, name, make) => {
    const orig = proto && proto[name];
    if (typeof orig !== 'function') return;
    const fn = make(orig);
    Object.defineProperty(fn, 'name', { value: name });
    proto[name] = fn;
  };
  wrap(window.MediaDevices?.prototype, 'getUserMedia', orig => function (c) {
    return orig.call(this, rewriteRequest(c)).then(s => finish(s, c));
  });
  for (const n of ['getUserMedia', 'webkitGetUserMedia']) {
    wrap(window.Navigator?.prototype, n, orig => function (c, ok, ng) {
      return orig.call(this, rewriteRequest(c), s => { Promise.resolve(finish(s, c)).then(ok); }, ng);
    });
  }
  // 録音開始後に加工をオンへ戻すサイトもあるため、後からの変更も書き換える
  wrap(window.MediaStreamTrack?.prototype, 'applyConstraints', orig => function (c) {
    return orig.call(this, this.kind === 'audio' ? rewriteAudio(c) : c);
  });
})();
