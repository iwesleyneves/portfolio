(function () {
  /**
   * ============================================================================
   * CONFIGURAÇÃO DO SUPABASE (CONTADOR PRIVADO E ANÔNIMO COM COOKIES FIRST-PARTY)
   * ============================================================================
   */
  const SUPABASE_CONFIG = {
    url: 'https://dhhzyyhdulsbzpezrrew.supabase.co',
    anonKey: 'sb_publishable_MdKm_pnsiuAsqhKGkd5K2w_3U_fL2WP'
  };

  const COOKIE_KEYS = {
    VISITOR_ID: 'wn_vid',
    SESSION_ID: 'wn_sid',
    IGNORE_ADMIN: 'wn_admin_ignore',
    COOKIE_CONSENT: 'wn_cookie_ok'
  };

  const STORAGE_KEYS = {
    VISITED_UNIQUE: 'wn_portfolio_unique_v1',
    VISITOR_ID: 'wn_portfolio_vid_v2',
    IGNORE_ADMIN: 'wn_portfolio_ignore_me',
    GEO_CACHE: 'wn_portfolio_geo_v1',
    SESSION_TRACKED: 'wn_portfolio_session_tracked_v2',
    LOCAL_DEMO_EVENTS: 'wn_portfolio_local_events_v2'
  };

  const BOT_UA_REGEX =
    /bot|crawl|spider|slurp|lighthouse|headless|whatsapp|facebookexternalhit|linkedinbot|twitterbot|discordbot|telegrambot|slackbot|pingdom|uptime|prerender|vercel|pagespeed|gtmetrix/i;

  const SESSION_TTL_SECONDS = 30 * 60; // 30 minutos
  const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

  let currentSessionId = null;
  let currentVisitorId = null;
  let currentSessionTracked = false;
  let cachedSource = null;
  let cachedGeoPromise = null;

  /* ============================= */
  /* HELPERS DE COOKIE & STORAGE   */
  /* ============================= */
  const getCookie = name => {
    try {
      const prefix = `${encodeURIComponent(name)}=`;
      const parts = document.cookie ? document.cookie.split('; ') : [];
      for (const part of parts) {
        if (part.startsWith(prefix)) {
          return decodeURIComponent(part.slice(prefix.length));
        }
      }
      return null;
    } catch {
      return null;
    }
  };

  const setCookie = (name, value, maxAgeSeconds) => {
    try {
      const secure = location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; Max-Age=${maxAgeSeconds}; Path=/; SameSite=Lax${secure}`;
    } catch {}
  };

  const deleteCookie = name => {
    try {
      document.cookie = `${encodeURIComponent(name)}=; Max-Age=0; Path=/; SameSite=Lax`;
    } catch {}
  };

  const randomId = prefix => {
    if (window.crypto?.randomUUID) {
      return `${prefix}_${window.crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    }
    return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-6)}`;
  };

  const escapeHtml = value =>
    String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const isConfigured = () =>
    Boolean(SUPABASE_CONFIG.url && SUPABASE_CONFIG.anonKey && SUPABASE_CONFIG.url.startsWith('http'));

  const isLocalhost = () =>
    location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.protocol === 'file:';

  const isBotClient = () => {
    try {
      if (navigator.webdriver) return true;
      const ua = navigator.userAgent || '';
      if (!ua || BOT_UA_REGEX.test(ua)) return true;
      if (window.outerWidth === 0 && window.outerHeight === 0) return true;
      return false;
    } catch {
      return false;
    }
  };

  /* ============================= */
  /* CONTROLE DE EXCLUSÃO ADMIN    */
  /* ============================= */
  const isIgnoredBrowser = () => {
    let fromCookie = false;
    let fromStorage = false;
    try {
      fromCookie = getCookie(COOKIE_KEYS.IGNORE_ADMIN) === '1';
    } catch {}
    try {
      fromStorage = localStorage.getItem(STORAGE_KEYS.IGNORE_ADMIN) === 'true';
    } catch {}

    if (fromCookie && !fromStorage) {
      try {
        localStorage.setItem(STORAGE_KEYS.IGNORE_ADMIN, 'true');
      } catch {}
    } else if (fromStorage && !fromCookie) {
      setCookie(COOKIE_KEYS.IGNORE_ADMIN, '1', ONE_YEAR_SECONDS);
    }

    return fromCookie || fromStorage;
  };

  const setIgnoredBrowser = enabled => {
    if (enabled) {
      setCookie(COOKIE_KEYS.IGNORE_ADMIN, '1', ONE_YEAR_SECONDS);
      try {
        localStorage.setItem(STORAGE_KEYS.IGNORE_ADMIN, 'true');
      } catch {}
    } else {
      deleteCookie(COOKIE_KEYS.IGNORE_ADMIN);
      try {
        localStorage.removeItem(STORAGE_KEYS.IGNORE_ADMIN);
      } catch {}
    }
  };

  const getOrCreateVisitorId = () => {
    if (currentVisitorId) return { vid: currentVisitorId, isNew: false };
    let vid = getCookie(COOKIE_KEYS.VISITOR_ID);
    if (!vid) {
      try {
        vid = localStorage.getItem(STORAGE_KEYS.VISITOR_ID);
      } catch {}
    }
    const isNew = !vid;
    if (!vid) vid = randomId('v');

    setCookie(COOKIE_KEYS.VISITOR_ID, vid, ONE_YEAR_SECONDS);
    try {
      localStorage.setItem(STORAGE_KEYS.VISITOR_ID, vid);
    } catch {}

    currentVisitorId = vid;
    return { vid, isNew };
  };

  const getOrCreateSessionId = () => {
    let sid = getCookie(COOKIE_KEYS.SESSION_ID) || currentSessionId;
    const isNewSession = !sid;
    if (!sid) sid = randomId('s');
    setCookie(COOKIE_KEYS.SESSION_ID, sid, SESSION_TTL_SECONDS);
    currentSessionId = sid;
    return { sid, isNewSession };
  };

  const touchSessionCookie = () => {
    if (currentSessionId) {
      setCookie(COOKIE_KEYS.SESSION_ID, currentSessionId, SESSION_TTL_SECONDS);
    }
  };

  /* ============================= */
  /* DETECÇÃO DE ORIGEM / OS / GEO */
  /* ============================= */
  const getOSName = () => {
    const ua = navigator.userAgent || '';
    const platform = navigator.platform || '';
    if (/android/i.test(ua)) return 'Android';
    if (/iPad|iPhone|iPod/.test(ua) || (platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iOS';
    if (/Windows/i.test(ua)) return 'Windows';
    if (/Mac OS X|Macintosh/i.test(ua)) return 'macOS';
    if (/Linux/i.test(ua)) return 'Linux';
    return 'Outro';
  };

  const getBrowserName = () => {
    const ua = navigator.userAgent || '';
    if (/Edg\//i.test(ua)) return 'Edge';
    if (/OPR\/|Opera/i.test(ua)) return 'Opera';
    if (/SamsungBrowser/i.test(ua)) return 'Samsung';
    if (/Firefox\//i.test(ua)) return 'Firefox';
    if (/CriOS|Chrome\//i.test(ua)) return 'Chrome';
    if (/Safari\//i.test(ua)) return 'Safari';
    return 'Outro';
  };

  const getDeviceType = () => {
    const os = getOSName();
    if (os === 'Android' || os === 'iOS' || window.innerWidth <= 768) return 'mobile';
    return 'desktop';
  };

  const normalizeChannelTag = raw => {
    const clean = String(raw || '')
      .trim()
      .toLowerCase();
    if (!clean) return null;
    if (/^(cv|curriculo|currículo|resume|pdf)$/.test(clean)) return 'CV (PDF)';
    if (/^(linkedin|in|lnkd)$/.test(clean)) return 'LinkedIn';
    if (/^(github|gh)$/.test(clean)) return 'GitHub';
    if (/^(instagram|ig|insta)$/.test(clean)) return 'Instagram';
    if (/^(whatsapp|wpp|wa|zap)$/.test(clean)) return 'WhatsApp';
    if (/^(twitter|x|tco)$/.test(clean)) return 'X / Twitter';
    if (/^(facebook|fb)$/.test(clean)) return 'Facebook';
    if (/^(telegram|tg)$/.test(clean)) return 'Telegram';
    if (/^(google|g)$/.test(clean)) return 'Google';
    if (/^(email|mail|gmail)$/.test(clean)) return 'Email';
    if (/^(qr|qrcode)$/.test(clean)) return 'QR Code';
    if (/^(youtube|yt)$/.test(clean)) return 'YouTube';
    return clean.charAt(0).toUpperCase() + clean.slice(1).slice(0, 32);
  };

  const normalizeReferrerHost = host => {
    const h = String(host || '')
      .toLowerCase()
      .replace(/^www\./, '');
    if (!h) return 'Direto';
    if (h.includes('linkedin.com') || h === 'lnkd.in') return 'LinkedIn';
    if (h.includes('instagram.com')) return 'Instagram';
    if (h.includes('github.com') || h.includes('github.io')) return 'GitHub';
    if (h === 't.co' || h.includes('twitter.com') || h === 'x.com') return 'X / Twitter';
    if (h.includes('facebook.com') || h === 'fb.com') return 'Facebook';
    if (h.includes('whatsapp.com') || h === 'wa.me') return 'WhatsApp';
    if (h.includes('t.me') || h.includes('telegram.org')) return 'Telegram';
    if (h.includes('google.')) return 'Google';
    if (h.includes('bing.com')) return 'Bing';
    if (h.includes('duckduckgo.com')) return 'DuckDuckGo';
    if (h.includes('youtube.com') || h === 'youtu.be') return 'YouTube';
    return h;
  };

  const resolveSourceInfo = () => {
    if (cachedSource) return cachedSource;

    const params = new URLSearchParams(window.location.search);
    const paramSource = params.get('ref') || params.get('utm_source') || params.get('source') || params.get('src');
    const utmCampaign = (params.get('utm_campaign') || params.get('campaign') || '').trim().slice(0, 64) || null;

    let referrerDomain = 'direto';
    let sourceChannel = 'Direto';

    if (document.referrer) {
      try {
        const refUrl = new URL(document.referrer);
        if (refUrl.hostname === location.hostname) {
          referrerDomain = 'interno';
          sourceChannel = 'Interno';
        } else {
          referrerDomain = refUrl.hostname.replace(/^www\./, '');
          sourceChannel = normalizeReferrerHost(referrerDomain);
        }
      } catch {
        if (/android-app:\/\/com\.linkedin/i.test(document.referrer)) {
          referrerDomain = 'linkedin.com';
          sourceChannel = 'LinkedIn';
        } else if (/android-app:\/\/com\.instagram/i.test(document.referrer)) {
          referrerDomain = 'instagram.com';
          sourceChannel = 'Instagram';
        } else if (/android-app:\/\/com\.whatsapp/i.test(document.referrer)) {
          referrerDomain = 'whatsapp.com';
          sourceChannel = 'WhatsApp';
        }
      }
    }

    if (paramSource) {
      const normalized = normalizeChannelTag(paramSource);
      if (normalized) {
        sourceChannel = normalized;
        if (referrerDomain === 'direto' || referrerDomain === 'interno') {
          referrerDomain = normalized.toLowerCase();
        }
      }
    }

    // Limpa os parâmetros de rastreamento da URL para manter o link bonito para o visitante
    const trackingKeys = ['ref', 'utm_source', 'utm_medium', 'utm_campaign', 'source', 'src', 'campaign'];
    let mutated = false;
    trackingKeys.forEach(key => {
      if (params.has(key)) {
        params.delete(key);
        mutated = true;
      }
    });
    if (mutated && window.history?.replaceState) {
      const nextSearch = params.toString();
      const cleanUrl = `${location.pathname}${nextSearch ? `?${nextSearch}` : ''}${location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
    }

    cachedSource = { sourceChannel, referrerDomain, utmCampaign };
    return cachedSource;
  };

  const fetchGeoInfo = () => {
    if (cachedGeoPromise) return cachedGeoPromise;

    cachedGeoPromise = (async () => {
      if (isLocalhost()) return { country: null, region: null, city: null, isBot: false };
      try {
        const cached = sessionStorage.getItem(STORAGE_KEYS.GEO_CACHE);
        if (cached) return JSON.parse(cached);
      } catch {}

      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeout = setTimeout(() => controller?.abort(), 2200);
      try {
        const res = await fetch('/api/geo', {
          method: 'GET',
          cache: 'no-store',
          signal: controller?.signal
        });
        clearTimeout(timeout);
        if (!res.ok) return { country: null, region: null, city: null, isBot: false };
        const data = await res.json();
        const result = {
          country: data?.country || null,
          region: data?.region || null,
          city: data?.city || null,
          isBot: Boolean(data?.isBot)
        };
        try {
          sessionStorage.setItem(STORAGE_KEYS.GEO_CACHE, JSON.stringify(result));
        } catch {}
        return result;
      } catch {
        clearTimeout(timeout);
        return { country: null, region: null, city: null, isBot: false };
      }
    })();

    return cachedGeoPromise;
  };

  /* ============================= */
  /* FALLBACK DEMO LOCAL           */
  /* ============================= */
  const recordLocalDemoEvent = payload => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.LOCAL_DEMO_EVENTS);
      const list = raw ? JSON.parse(raw) : [];
      list.push({ ...payload, created_at: new Date().toISOString() });
      localStorage.setItem(STORAGE_KEYS.LOCAL_DEMO_EVENTS, JSON.stringify(list.slice(-300)));
    } catch {}
  };

  const computeLocalDemoStats = periodDays => {
    const raw = localStorage.getItem(STORAGE_KEYS.LOCAL_DEMO_EVENTS);
    const allEvents = raw ? JSON.parse(raw) : [];
    const now = Date.now();
    const cutoff = periodDays ? now - periodDays * 86400000 : 0;
    const events = allEvents.filter(e => !cutoff || new Date(e.created_at).getTime() >= cutoff);

    const pageViews = events.filter(e => e.event_type === 'page_view');
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const viewsToday = allEvents.filter(
      e => e.event_type === 'page_view' && new Date(e.created_at).getTime() >= todayStart.getTime()
    ).length;
    const views7d = allEvents.filter(
      e => e.event_type === 'page_view' && new Date(e.created_at).getTime() >= now - 7 * 86400000
    ).length;

    const countBy = (arr, keyFn) => {
      const map = new Map();
      arr.forEach(item => {
        const k = keyFn(item);
        if (!k) return;
        map.set(k, (map.get(k) || 0) + 1);
      });
      return Array.from(map.entries())
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count);
    };

    const uniqueVisitors = new Set(
      events.filter(e => e.event_type === 'unique_visit' || e.visitor_id).map(e => e.visitor_id || e.created_at)
    ).size;

    const dayBuckets = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now - i * 86400000);
      const key = d.toISOString().slice(0, 10);
      const count = allEvents.filter(e => e.event_type === 'page_view' && e.created_at.slice(0, 10) === key).length;
      dayBuckets.push({ day: key, count });
    }

    const recentSessions = [];
    const seen = new Set();
    for (let i = events.length - 1; i >= 0 && recentSessions.length < 15; i--) {
      const e = events[i];
      if (e.event_type !== 'page_view') continue;
      const sid = e.session_id || `${e.created_at}_${i}`;
      if (seen.has(sid)) continue;
      seen.add(sid);
      const clicks = events
        .filter(c => c.session_id === e.session_id && c.event_type.startsWith('click_'))
        .map(c => c.event_type);
      recentSessions.push({
        session_id: e.session_id,
        created_at: e.created_at,
        source_channel: e.source_channel || e.referrer_domain || 'Direto',
        city: e.city,
        region: e.region,
        country: e.country,
        os_name: e.os_name || e.device_type,
        browser_name: e.browser_name || '',
        clicks: Array.from(new Set(clicks))
      });
    }

    return {
      demoMode: true,
      total_views: pageViews.length,
      unique_visitors: uniqueVisitors,
      views_today: viewsToday,
      views_7d: views7d,
      click_cv: events.filter(e => e.event_type === 'click_cv').length,
      click_github: events.filter(e => e.event_type === 'click_github').length,
      click_linkedin: events.filter(e => e.event_type === 'click_linkedin').length,
      click_email: events.filter(e => e.event_type === 'click_email').length,
      click_drive_certs: events.filter(e => e.event_type === 'click_drive_certs').length,
      desktop_views: pageViews.filter(e => e.device_type === 'desktop').length,
      mobile_views: pageViews.filter(e => e.device_type === 'mobile').length,
      top_sources: countBy(pageViews, e => e.source_channel || e.referrer_domain || 'Direto').slice(0, 6),
      top_locations: countBy(pageViews, e => [e.city, e.region, e.country].filter(Boolean).join(', ')).slice(0, 6),
      top_os: countBy(pageViews, e => e.os_name || 'Outro').slice(0, 5),
      top_browsers: countBy(pageViews, e => e.browser_name || 'Outro').slice(0, 5),
      daily_views: dayBuckets,
      recent_visits: recentSessions
    };
  };

  /* ============================= */
  /* ENVIO DE EVENTOS AO SUPABASE  */
  /* ============================= */
  async function sendEvent(eventType, { waitGeo = false } = {}) {
    if (isIgnoredBrowser() || isBotClient()) return;

    const { vid } = getOrCreateVisitorId();
    const { sid } = getOrCreateSessionId();
    const device = getDeviceType();
    const osName = getOSName();
    const browserName = getBrowserName();
    const { sourceChannel, referrerDomain, utmCampaign } = resolveSourceInfo();
    const host = location.hostname || 'local';

    let geo = { country: null, region: null, city: null, isBot: false };
    if (waitGeo || cachedGeoPromise) {
      geo = await fetchGeoInfo();
      if (geo.isBot) return;
    }

    // Revalida após await caso o usuário tenha aberto ?admin ou marcado ignore nesse meio tempo
    if (isIgnoredBrowser()) return;

    const payload = {
      event_type: eventType,
      device_type: device,
      referrer_domain: referrerDomain,
      host_domain: host,
      visitor_id: vid,
      session_id: sid,
      source_channel: sourceChannel,
      utm_campaign: utmCampaign,
      country: geo.country,
      region: geo.region,
      city: geo.city,
      os_name: osName,
      browser_name: browserName
    };

    recordLocalDemoEvent(payload);

    if (isLocalhost() || !isConfigured()) return;

    try {
      const endpoint = `${SUPABASE_CONFIG.url.replace(/\/$/, '')}/rest/v1/portfolio_events`;
      const response = await fetch(endpoint, {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_CONFIG.anonKey,
          Authorization: `Bearer ${SUPABASE_CONFIG.anonKey}`,
          Prefer: 'return=minimal'
        },
        body: JSON.stringify(payload)
      });

      // Fallback de compatibilidade: caso o usuário ainda não tenha rodado o SQL com as novas colunas
      if (!response.ok && response.status === 400) {
        await fetch(endpoint, {
          method: 'POST',
          keepalive: true,
          headers: {
            'Content-Type': 'application/json',
            apikey: SUPABASE_CONFIG.anonKey,
            Authorization: `Bearer ${SUPABASE_CONFIG.anonKey}`,
            Prefer: 'return=minimal'
          },
          body: JSON.stringify({
            event_type: eventType,
            device_type: device,
            referrer_domain: sourceChannel.toLowerCase(),
            host_domain: host
          })
        });
      }
    } catch {
      // Falha silenciosa para nunca atrapalhar a experiência do visitante
    }
  }

  async function trackInitialVisit() {
    if (isIgnoredBrowser() || isBotClient()) return;

    const { isNew: isNewVisitor } = getOrCreateVisitorId();
    const { sid, isNewSession } = getOrCreateSessionId();

    const geo = await fetchGeoInfo();
    if (geo.isBot || isIgnoredBrowser()) return;

    // Visitante único real (cookie 365d + fallback localStorage legado)
    let legacyVisited = false;
    try {
      legacyVisited = Boolean(localStorage.getItem(STORAGE_KEYS.VISITED_UNIQUE));
    } catch {}

    if (isNewVisitor && !legacyVisited) {
      try {
        localStorage.setItem(STORAGE_KEYS.VISITED_UNIQUE, '1');
      } catch {}
      currentSessionTracked = true;
      try {
        sessionStorage.setItem(STORAGE_KEYS.SESSION_TRACKED, sid);
      } catch {}
      sendEvent('unique_visit', { waitGeo: true });
    }

    // Pageview deduplicado por cookie de sessão de 30 minutos (evita duplicar em F5 ou nova aba)
    if (isNewSession) {
      currentSessionTracked = true;
      try {
        sessionStorage.setItem(STORAGE_KEYS.SESSION_TRACKED, sid);
      } catch {}
      sendEvent('page_view', { waitGeo: true });
    }
  }

  function bindClickTracking() {
    const trackClick = eventType => {
      touchSessionCookie();
      sendEvent(eventType);
    };

    document.querySelectorAll('a[href*="CurriculoWesleyNeves.pdf"]').forEach(el => {
      el.addEventListener('click', () => trackClick('click_cv'));
    });

    document.querySelectorAll('a[href*="github.com/iwesleyneves"]').forEach(el => {
      el.addEventListener('click', () => trackClick('click_github'));
    });

    document.querySelectorAll('a[href*="linkedin.com/in/iwesleyneves"]').forEach(el => {
      el.addEventListener('click', () => trackClick('click_linkedin'));
    });

    document.querySelectorAll('a[href^="mailto:"]').forEach(el => {
      el.addEventListener('click', () => trackClick('click_email'));
    });

    document.querySelectorAll('.certificates-link').forEach(el => {
      el.addEventListener('click', () => trackClick('click_drive_certs'));
    });
  }

  /* ============================= */
  /* RPCs DO SUPABASE (ADMIN)      */
  /* ============================= */
  async function callSupabaseRpc(fnName, body) {
    const endpoint = `${SUPABASE_CONFIG.url.replace(/\/$/, '')}/rest/v1/rpc/${fnName}`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_CONFIG.anonKey,
        Authorization: `Bearer ${SUPABASE_CONFIG.anonKey}`
      },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      const err = new Error('Função RPC indisponível ou PIN incorreto.');
      err.status = response.status;
      throw err;
    }

    const data = await response.json();
    if (data && data.error) {
      throw new Error(data.error);
    }
    return data;
  }

  async function fetchStatsFromSupabase(pinCode, periodDays = null) {
    if (!isConfigured()) {
      if (pinCode !== 'admin' && pinCode !== '1234' && pinCode.length < 4) {
        throw new Error('PIN inválido.');
      }
      return computeLocalDemoStats(periodDays);
    }

    try {
      const data = await callSupabaseRpc('get_portfolio_stats', {
        pin_input: pinCode,
        period_days: periodDays
      });
      return normalizeServerStats(data);
    } catch (err) {
      // Fallback para a assinatura antiga get_portfolio_stats(pin_input) caso o SQL v2 ainda não tenha sido aplicado
      if (err.status === 404 || err.status === 400) {
        const legacy = await callSupabaseRpc('get_portfolio_stats', { pin_input: pinCode });
        return normalizeServerStats(legacy, true);
      }
      throw err;
    }
  }

  function normalizeServerStats(raw, isLegacySchema = false) {
    const topSources = Array.isArray(raw.top_sources)
      ? raw.top_sources.map(item => ({
          label: item.source || item.label || item.domain || 'Direto',
          count: Number(item.count) || 0
        }))
      : Array.isArray(raw.top_referrers)
        ? raw.top_referrers.map(item => ({
            label: normalizeReferrerHost(item.domain),
            count: Number(item.count) || 0
          }))
        : [];

    const topLocations = Array.isArray(raw.top_locations)
      ? raw.top_locations.map(item => ({
          label: item.location || item.label || 'Desconhecido',
          count: Number(item.count) || 0
        }))
      : [];

    const topOs = Array.isArray(raw.top_os)
      ? raw.top_os.map(item => ({ label: item.os || item.label || 'Outro', count: Number(item.count) || 0 }))
      : [];

    const topBrowsers = Array.isArray(raw.top_browsers)
      ? raw.top_browsers.map(item => ({ label: item.browser || item.label || 'Outro', count: Number(item.count) || 0 }))
      : [];

    return {
      isLegacySchema,
      total_views: Number(raw.total_views) || 0,
      unique_visitors: Number(raw.unique_visitors) || 0,
      views_today: Number(raw.views_today) || 0,
      views_7d: Number(raw.views_7d) || 0,
      click_cv: Number(raw.click_cv) || 0,
      click_github: Number(raw.click_github) || 0,
      click_linkedin: Number(raw.click_linkedin) || 0,
      click_email: Number(raw.click_email) || 0,
      click_drive_certs: Number(raw.click_drive_certs) || 0,
      desktop_views: Number(raw.desktop_views) || 0,
      mobile_views: Number(raw.mobile_views) || 0,
      top_sources: topSources,
      top_locations: topLocations,
      top_os: topOs,
      top_browsers: topBrowsers,
      daily_views: Array.isArray(raw.daily_views) ? raw.daily_views : [],
      recent_visits: Array.isArray(raw.recent_visits) ? raw.recent_visits : []
    };
  }

  async function deleteSessionOnSupabase(pinCode, sessionId) {
    if (!sessionId) return;
    if (!isConfigured()) {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.LOCAL_DEMO_EVENTS);
        const list = raw ? JSON.parse(raw) : [];
        localStorage.setItem(
          STORAGE_KEYS.LOCAL_DEMO_EVENTS,
          JSON.stringify(list.filter(e => e.session_id !== sessionId))
        );
      } catch {}
      return;
    }

    try {
      await callSupabaseRpc('delete_portfolio_session', {
        pin_input: pinCode,
        target_session: sessionId
      });
    } catch {
      // Silencioso caso a RPC v2 ainda não exista no Supabase
    }
  }

  async function clearEventsOnSupabase(pinCode, scope) {
    if (!isConfigured()) {
      try {
        if (scope === 'all') {
          localStorage.removeItem(STORAGE_KEYS.LOCAL_DEMO_EVENTS);
        } else {
          const raw = localStorage.getItem(STORAGE_KEYS.LOCAL_DEMO_EVENTS);
          const list = raw ? JSON.parse(raw) : [];
          const todayStart = new Date();
          todayStart.setHours(0, 0, 0, 0);
          localStorage.setItem(
            STORAGE_KEYS.LOCAL_DEMO_EVENTS,
            JSON.stringify(list.filter(e => new Date(e.created_at).getTime() < todayStart.getTime()))
          );
        }
      } catch {}
      return { deleted: 1 };
    }

    return callSupabaseRpc('clear_portfolio_events', {
      pin_input: pinCode,
      scope_input: scope
    });
  }

  /* ============================= */
  /* TOAST & AVISO DE COOKIES      */
  /* ============================= */
  function showToast(message) {
    const existing = document.getElementById('analytics-toast');
    if (existing) existing.remove();
    const toast = document.createElement('div');
    toast.id = 'analytics-toast';
    toast.className = 'analytics-toast';
    toast.textContent = message;
    document.body.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('active'));
    setTimeout(() => {
      toast.classList.remove('active');
      setTimeout(() => toast.remove(), 350);
    }, 3200);
  }

  function showCookieNoticeIfNeeded() {
    if (isIgnoredBrowser() || isBotClient()) return;
    if (getCookie(COOKIE_KEYS.COOKIE_CONSENT) === '1') return;

    const banner = document.createElement('div');
    banner.className = 'analytics-cookie-banner';
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-label', 'Aviso de cookies');
    banner.innerHTML = `
      <p>Este site usa cookies anônimos essenciais para métricas internas de acesso, sem coletar dados pessoais.</p>
      <button type="button" class="analytics-cookie-banner__btn">Entendi</button>
    `;
    document.body.appendChild(banner);

    setTimeout(() => banner.classList.add('active'), 900);

    banner.querySelector('.analytics-cookie-banner__btn')?.addEventListener('click', () => {
      setCookie(COOKIE_KEYS.COOKIE_CONSENT, '1', ONE_YEAR_SECONDS);
      banner.classList.remove('active');
      setTimeout(() => banner.remove(), 350);
    });
  }

  /* ============================= */
  /* INTERFACE DO PAINEL ADMIN     */
  /* ============================= */
  function formatShortDate(isoString) {
    try {
      const date = new Date(isoString);
      const now = new Date();
      const sameDay =
        date.getDate() === now.getDate() &&
        date.getMonth() === now.getMonth() &&
        date.getFullYear() === now.getFullYear();
      const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      if (sameDay) return `Hoje ${time}`;
      const dayMonth = date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
      return `${dayMonth} ${time}`;
    } catch {
      return '';
    }
  }

  function formatDayLabel(yyyyMmDd) {
    if (!yyyyMmDd) return '';
    const parts = String(yyyyMmDd).split('-');
    if (parts.length !== 3) return yyyyMmDd;
    return `${parts[2]}/${parts[1]}`;
  }

  const CLICK_LABELS = {
    click_cv: 'CV',
    click_github: 'GitHub',
    click_linkedin: 'LinkedIn',
    click_email: 'Email',
    click_drive_certs: 'Drive'
  };

  function createAdminModal() {
    let modal = document.getElementById('analytics-admin-modal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'analytics-admin-modal';
    modal.className = 'analytics-modal';
    modal.innerHTML = `
      <div class="analytics-modal__overlay"></div>
      <div class="analytics-modal__box" role="dialog" aria-modal="true" aria-labelledby="analytics-modal-title">
        <div class="analytics-modal__head">
          <div class="analytics-modal__title-wrap">
            <span class="analytics-modal__badge">Admin</span>
            <h3 id="analytics-modal-title" class="analytics-modal__title">Analytics do Portfólio</h3>
          </div>
          <button type="button" class="analytics-modal__close" aria-label="Fechar painel">&times;</button>
        </div>
        <div id="analytics-modal-body"></div>
      </div>
    `;

    document.body.appendChild(modal);

    const close = () => {
      modal.classList.remove('active');
      document.body.style.overflow = '';
    };

    modal.querySelector('.analytics-modal__close').addEventListener('click', close);
    modal.querySelector('.analytics-modal__overlay').addEventListener('click', close);
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && modal.classList.contains('active')) close();
    });

    return modal;
  }

  function renderAuthScreen(bodyEl, onAuthenticated) {
    const configured = isConfigured();
    bodyEl.innerHTML = `
      <div class="analytics-auth">
        <p>Digite seu PIN secreto para consultar as estatísticas privadas do portfólio. Ao entrar, este navegador será marcado automaticamente para não contar suas próprias visitas.</p>
        <form class="analytics-auth__form" id="analytics-pin-form">
          <input
            type="password"
            id="analytics-pin-input"
            class="analytics-auth__input"
            placeholder="Digite seu PIN secreto..."
            autocomplete="current-password"
            required
          />
          <button type="submit" class="analytics-auth__btn">Acessar</button>
        </form>
        <div class="analytics-auth__error" id="analytics-pin-error"></div>
        ${
          !configured
            ? `<div class="analytics-setup-notice">
                <strong>Modo Demonstração Local ativo:</strong> Preencha <code>SUPABASE_CONFIG</code> em <code>js/modules/analytics.js</code> para sincronizar com a nuvem.
               </div>`
            : ''
        }
      </div>
    `;

    const form = bodyEl.querySelector('#analytics-pin-form');
    const input = bodyEl.querySelector('#analytics-pin-input');
    const errorEl = bodyEl.querySelector('#analytics-pin-error');
    setTimeout(() => input?.focus(), 60);

    form.addEventListener('submit', async e => {
      e.preventDefault();
      const pin = input.value.trim();
      if (!pin) return;
      errorEl.textContent = 'Autenticando...';
      try {
        // 1. Valida PIN carregando dados iniciais
        let stats = await fetchStatsFromSupabase(pin, null);

        // 2. Marca este dispositivo automaticamente (cookie + localStorage) para nunca mais contar suas visitas
        setIgnoredBrowser(true);

        // 3. Se este aparelho acabou de registrar visita antes do login, remove automaticamente essa sessão de teste
        let trackedSid = currentSessionTracked ? currentSessionId : null;
        if (!trackedSid) {
          try {
            trackedSid = sessionStorage.getItem(STORAGE_KEYS.SESSION_TRACKED);
          } catch {}
        }
        if (trackedSid) {
          await deleteSessionOnSupabase(pin, trackedSid);
          currentSessionTracked = false;
          try {
            sessionStorage.removeItem(STORAGE_KEYS.SESSION_TRACKED);
          } catch {}
          stats = await fetchStatsFromSupabase(pin, null);
        }

        onAuthenticated(stats, pin, null);
      } catch (err) {
        errorEl.textContent = err.message || 'PIN inválido.';
      }
    });
  }

  function renderRankingList(items, emptyText) {
    if (!items.length) {
      return `<li><span class="analytics-muted">${escapeHtml(emptyText)}</span><strong>—</strong></li>`;
    }
    const max = Math.max(1, ...items.map(i => i.count));
    return items
      .map(item => {
        const pct = Math.max(6, Math.round((item.count / max) * 100));
        return `
          <li class="analytics-bar-row">
            <div class="analytics-bar-row__top">
              <span>${escapeHtml(item.label)}</span>
              <strong>${item.count}</strong>
            </div>
            <div class="analytics-bar-row__track">
              <div class="analytics-bar-row__fill" style="width: ${pct}%"></div>
            </div>
          </li>
        `;
      })
      .join('');
  }

  function renderDailyChart(dailyViews) {
    if (!dailyViews.length) {
      return '<p class="analytics-empty-note">Sem histórico diário disponível ainda.</p>';
    }
    const max = Math.max(1, ...dailyViews.map(d => Number(d.count) || 0));
    return `
      <div class="analytics-chart">
        ${dailyViews
          .map(d => {
            const count = Number(d.count) || 0;
            const heightPct = count > 0 ? Math.max(10, Math.round((count / max) * 100)) : 4;
            return `
              <div class="analytics-chart__col" title="${escapeHtml(formatDayLabel(d.day))}: ${count} visitas">
                <span class="analytics-chart__val">${count}</span>
                <div class="analytics-chart__bar-wrap">
                  <div class="analytics-chart__bar ${count === 0 ? 'is-zero' : ''}" style="height: ${heightPct}%"></div>
                </div>
                <span class="analytics-chart__day">${escapeHtml(formatDayLabel(d.day))}</span>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  function renderDashboardScreen(bodyEl, stats, pinCode, activePeriod = null) {
    const totalViews = Number(stats.total_views) || 0;
    const uniqueVisitors = Number(stats.unique_visitors) || 0;
    const clickCv = Number(stats.click_cv) || 0;
    const cvRate = totalViews > 0 ? Math.min(100, Math.round((clickCv / Math.max(uniqueVisitors, 1)) * 100)) : 0;

    const desktopViews = Number(stats.desktop_views) || 0;
    const mobileViews = Number(stats.mobile_views) || 0;
    const deviceTotal = Math.max(1, desktopViews + mobileViews);
    const desktopPct = Math.round((desktopViews / deviceTotal) * 100);
    const mobilePct = 100 - desktopPct;

    const ignored = isIgnoredBrowser();
    const baseUrl = `${location.origin}${location.pathname}`;

    const periods = [
      { label: 'Tudo', days: null },
      { label: '30 dias', days: 30 },
      { label: '7 dias', days: 7 },
      { label: 'Hoje', days: 1 }
    ];

    const presetLinks = [
      { label: 'Currículo (PDF)', ref: 'cv' },
      { label: 'LinkedIn', ref: 'linkedin' },
      { label: 'Instagram', ref: 'instagram' },
      { label: 'WhatsApp', ref: 'whatsapp' },
      { label: 'GitHub', ref: 'github' }
    ];

    bodyEl.innerHTML = `
      <div class="analytics-dashboard">
        ${
          stats.isLegacySchema
            ? `<div class="analytics-setup-notice">
                <strong>Atualização SQL pendente:</strong> Execute o novo script de migração no SQL Editor do Supabase para liberar filtro por período, gráfico diário, cidades, sistema operacional, histórico recente e botões de limpeza.
              </div>`
            : ''
        }

        <div class="analytics-toolbar">
          <div class="analytics-periods" role="tablist" aria-label="Período">
            ${periods
              .map(
                p => `
              <button
                type="button"
                class="analytics-period-btn ${activePeriod === p.days ? 'active' : ''}"
                data-period="${p.days === null ? 'all' : p.days}"
              >${p.label}</button>
            `
              )
              .join('')}
          </div>
          <span class="analytics-status-pill ${ignored ? 'is-protected' : ''}">
            ${ignored ? 'Seu dispositivo: Ignorado' : 'Seu dispositivo: Contando'}
          </span>
        </div>

        <div class="analytics-grid analytics-grid--4">
          <div class="analytics-card">
            <span class="analytics-card__label">Visitas (Sessões)</span>
            <strong class="analytics-card__value">${totalViews}</strong>
            <span class="analytics-card__sub">${Number(stats.views_today) || 0} hoje • ${Number(stats.views_7d) || 0} últimos 7d</span>
          </div>
          <div class="analytics-card">
            <span class="analytics-card__label">Visitantes Únicos</span>
            <strong class="analytics-card__value">${uniqueVisitors}</strong>
            <span class="analytics-card__sub">Cookie anônimo (365d)</span>
          </div>
          <div class="analytics-card">
            <span class="analytics-card__label">Downloads do CV</span>
            <strong class="analytics-card__value">${clickCv}</strong>
            <span class="analytics-card__sub">Cliques em Baixar CV</span>
          </div>
          <div class="analytics-card">
            <span class="analytics-card__label">Conversão CV</span>
            <strong class="analytics-card__value">${cvRate}%</strong>
            <span class="analytics-card__sub">CV / Visitantes únicos</span>
          </div>
        </div>

        <div class="analytics-meta-box analytics-chart-box">
          <h4>Visitas nos últimos 7 dias</h4>
          ${renderDailyChart(stats.daily_views)}
        </div>

        <h4 class="analytics-section-title">Interações & Cliques</h4>
        <div class="analytics-clicks-grid">
          <div class="analytics-click-pill"><span>GitHub</span><strong>${Number(stats.click_github) || 0}</strong></div>
          <div class="analytics-click-pill"><span>LinkedIn</span><strong>${Number(stats.click_linkedin) || 0}</strong></div>
          <div class="analytics-click-pill"><span>Email</span><strong>${Number(stats.click_email) || 0}</strong></div>
          <div class="analytics-click-pill"><span>Drive (Certs)</span><strong>${Number(stats.click_drive_certs) || 0}</strong></div>
        </div>

        <div class="analytics-meta-row">
          <div class="analytics-meta-box">
            <h4>Origens / Canais</h4>
            <ul class="analytics-list">
              ${renderRankingList(stats.top_sources, 'Acesso direto')}
            </ul>
          </div>
          <div class="analytics-meta-box">
            <h4>Locais (Cidade / UF / País)</h4>
            <ul class="analytics-list">
              ${renderRankingList(stats.top_locations, 'Disponível via Vercel (/api/geo)')}
            </ul>
          </div>
        </div>

        <div class="analytics-meta-row">
          <div class="analytics-meta-box">
            <h4>Dispositivos & Sistemas</h4>
            <ul class="analytics-list">
              <li><span>Desktop</span><strong>${desktopViews} (${desktopPct}%)</strong></li>
              <li><span>Mobile</span><strong>${mobileViews} (${mobilePct}%)</strong></li>
            </ul>
            ${
              stats.top_os.length
                ? `<div class="analytics-sublist">${stats.top_os
                    .map(o => `<span class="analytics-chip">${escapeHtml(o.label)}: <strong>${o.count}</strong></span>`)
                    .join('')}</div>`
                : ''
            }
          </div>
          <div class="analytics-meta-box">
            <h4>Navegadores</h4>
            <ul class="analytics-list">
              ${renderRankingList(stats.top_browsers, 'Sem dados ainda')}
            </ul>
          </div>
        </div>

        <div class="analytics-meta-box analytics-recent-box">
          <h4>Visitas Recentes</h4>
          ${
            stats.recent_visits.length
              ? `<ul class="analytics-recent-list">
                  ${stats.recent_visits
                    .map(v => {
                      const loc = [v.city, v.region, v.country].filter(Boolean).join(', ') || 'Local n/d';
                      const sys = [v.os_name, v.browser_name].filter(Boolean).join(' • ') || 'Dispositivo';
                      const clicksHtml = (Array.isArray(v.clicks) ? v.clicks : [])
                        .filter(c => CLICK_LABELS[c])
                        .map(c => `<span class="analytics-click-tag">${CLICK_LABELS[c]}</span>`)
                        .join('');
                      return `
                        <li class="analytics-recent-item">
                          <div class="analytics-recent-item__main">
                            <span class="analytics-recent-item__source">${escapeHtml(v.source_channel || 'Direto')}</span>
                            <span class="analytics-recent-item__meta">${escapeHtml(formatShortDate(v.created_at))} • ${escapeHtml(loc)} • ${escapeHtml(sys)}</span>
                            ${clicksHtml ? `<div class="analytics-recent-item__clicks">${clicksHtml}</div>` : ''}
                          </div>
                          ${
                            v.session_id
                              ? `<button type="button" class="analytics-del-session" data-sid="${escapeHtml(v.session_id)}" title="Remover esta visita (ex: teste meu)">&times;</button>`
                              : ''
                          }
                        </li>
                      `;
                    })
                    .join('')}
                </ul>`
              : '<p class="analytics-empty-note">Nenhuma visita registrada neste período.</p>'
          }
        </div>

        <div class="analytics-meta-box analytics-links-box">
          <h4>Gerador de Links Rastreáveis (Copie e cole nas suas redes/CV)</h4>
          <div class="analytics-link-chips">
            ${presetLinks
              .map(
                p => `
              <button type="button" class="analytics-copy-chip" data-copy-url="${escapeHtml(`${baseUrl}?ref=${p.ref}`)}">
                ${escapeHtml(p.label)}
              </button>
            `
              )
              .join('')}
            <button type="button" class="analytics-copy-chip analytics-copy-chip--ignore" data-copy-url="${escapeHtml(`${baseUrl}?ignore=1`)}">
              Link p/ ignorar meu celular
            </button>
          </div>
          <div class="analytics-custom-ref">
            <input type="text" id="analytics-custom-ref-input" placeholder="Tag personalizada (ex: vaga-nubank)" maxlength="32" />
            <button type="button" class="analytics-btn-secondary" id="analytics-custom-ref-btn">Copiar link</button>
          </div>
        </div>

        <div class="analytics-footer">
          <label class="analytics-toggle-ignore">
            <input type="checkbox" id="analytics-ignore-checkbox" ${ignored ? 'checked' : ''} />
            <span>Ignorar meus acessos neste navegador (Cookie + LocalStorage)</span>
          </label>
          <div class="analytics-actions">
            <button type="button" class="analytics-btn-secondary" id="analytics-refresh-btn">Atualizar</button>
            <button type="button" class="analytics-btn-danger" id="analytics-clear-today-btn">Limpar hoje</button>
            <button type="button" class="analytics-btn-danger" id="analytics-clear-all-btn">Zerar tudo</button>
          </div>
        </div>
      </div>
    `;

    // Troca de período
    bodyEl.querySelectorAll('.analytics-period-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const val = btn.getAttribute('data-period');
        const nextPeriod = val === 'all' ? null : Number(val);
        btn.textContent = '...';
        try {
          const updated = await fetchStatsFromSupabase(pinCode, nextPeriod);
          renderDashboardScreen(bodyEl, updated, pinCode, nextPeriod);
        } catch {
          showToast('Erro ao filtrar período.');
        }
      });
    });

    // Excluir visita individual
    bodyEl.querySelectorAll('.analytics-del-session').forEach(btn => {
      btn.addEventListener('click', async () => {
        const sid = btn.getAttribute('data-sid');
        if (!sid) return;
        btn.disabled = true;
        btn.textContent = '…';
        try {
          await deleteSessionOnSupabase(pinCode, sid);
          const updated = await fetchStatsFromSupabase(pinCode, activePeriod);
          renderDashboardScreen(bodyEl, updated, pinCode, activePeriod);
          showToast('Visita removida.');
        } catch {
          btn.disabled = false;
          btn.textContent = '×';
          showToast('Erro ao remover visita.');
        }
      });
    });

    // Copiar links rastreáveis
    const copyText = async text => {
      try {
        await navigator.clipboard.writeText(text);
        showToast(`Link copiado: ${text}`);
      } catch {
        window.prompt('Copie o link abaixo:', text);
      }
    };

    bodyEl.querySelectorAll('.analytics-copy-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        const url = btn.getAttribute('data-copy-url');
        if (url) copyText(url);
      });
    });

    const customInput = bodyEl.querySelector('#analytics-custom-ref-input');
    const customBtn = bodyEl.querySelector('#analytics-custom-ref-btn');
    customBtn?.addEventListener('click', () => {
      const slug = (customInput?.value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '');
      if (!slug) {
        showToast('Digite uma tag (ex: vaga-empresa).');
        customInput?.focus();
        return;
      }
      copyText(`${baseUrl}?ref=${slug}`);
    });

    // Toggle ignorar dispositivo
    const ignoreCheckbox = bodyEl.querySelector('#analytics-ignore-checkbox');
    ignoreCheckbox?.addEventListener('change', e => {
      setIgnoredBrowser(Boolean(e.target.checked));
      const pill = bodyEl.querySelector('.analytics-status-pill');
      if (pill) {
        pill.classList.toggle('is-protected', e.target.checked);
        pill.textContent = e.target.checked ? 'Seu dispositivo: Ignorado' : 'Seu dispositivo: Contando';
      }
      showToast(e.target.checked ? 'Este dispositivo agora é ignorado.' : 'Este dispositivo voltará a contar.');
    });

    // Botão atualizar
    const refreshBtn = bodyEl.querySelector('#analytics-refresh-btn');
    refreshBtn?.addEventListener('click', async () => {
      refreshBtn.textContent = 'Atualizando...';
      try {
        const updated = await fetchStatsFromSupabase(pinCode, activePeriod);
        renderDashboardScreen(bodyEl, updated, pinCode, activePeriod);
      } catch {
        refreshBtn.textContent = 'Erro';
      }
    });

    // Botões de limpeza (com confirmação)
    const bindClearBtn = (id, scope, confirmMsg) => {
      const btn = bodyEl.querySelector(id);
      btn?.addEventListener('click', async () => {
        if (!window.confirm(confirmMsg)) return;
        btn.disabled = true;
        const prev = btn.textContent;
        btn.textContent = 'Limpando...';
        try {
          await clearEventsOnSupabase(pinCode, scope);
          const updated = await fetchStatsFromSupabase(pinCode, activePeriod);
          renderDashboardScreen(bodyEl, updated, pinCode, activePeriod);
          showToast(scope === 'all' ? 'Todas as estatísticas foram zeradas.' : 'Eventos de hoje removidos.');
        } catch (err) {
          btn.disabled = false;
          btn.textContent = prev;
          showToast(err.message || 'Rode o SQL de migração para ativar a limpeza.');
        }
      });
    };

    bindClearBtn(
      '#analytics-clear-today-btn',
      'today',
      'Apagar todas as visitas e cliques registrados hoje?'
    );
    bindClearBtn(
      '#analytics-clear-all-btn',
      'all',
      'ATENÇÃO: Isso vai apagar TODO o histórico de visitas do banco de dados. Deseja continuar?'
    );
  }

  function openAdminModal() {
    const modal = createAdminModal();
    const bodyEl = modal.querySelector('#analytics-modal-body');
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';

    renderAuthScreen(bodyEl, (stats, pinCode, period) => {
      renderDashboardScreen(bodyEl, stats, pinCode, period);
    });
  }

  function handleAdminUrlParams() {
    const params = new URLSearchParams(window.location.search);
    const hasAdmin = params.has('admin');
    const adminValue = params.get('admin');
    const hasIgnore = params.has('ignore') || adminValue === 'ignore';
    const hasUnignore = params.has('unignore');

    if (hasIgnore) {
      setIgnoredBrowser(true);
      params.delete('ignore');
      if (adminValue === 'ignore') params.delete('admin');
      const nextSearch = params.toString();
      if (window.history?.replaceState) {
        window.history.replaceState({}, '', `${location.pathname}${nextSearch ? `?${nextSearch}` : ''}${location.hash}`);
      }
      setTimeout(() => showToast('Dispositivo marcado! Suas visitas aqui não serão mais contadas.'), 500);
      return { skipTracking: true, openModal: false };
    }

    if (hasUnignore) {
      setIgnoredBrowser(false);
      params.delete('unignore');
      const nextSearch = params.toString();
      if (window.history?.replaceState) {
        window.history.replaceState({}, '', `${location.pathname}${nextSearch ? `?${nextSearch}` : ''}${location.hash}`);
      }
      setTimeout(() => showToast('Modo visitante reativado neste navegador.'), 500);
      return { skipTracking: false, openModal: false };
    }

    if (hasAdmin) {
      return { skipTracking: true, openModal: true };
    }

    return { skipTracking: false, openModal: false };
  }

  function bindAdminTriggers(openImmediately) {
    const logo = document.querySelector('.navbar .logo');
    if (logo) {
      let clicks = 0;
      let timer = 0;
      logo.addEventListener('click', () => {
        clicks += 1;
        clearTimeout(timer);
        if (clicks >= 5) {
          clicks = 0;
          openAdminModal();
        } else {
          timer = setTimeout(() => {
            clicks = 0;
          }, 1800);
        }
      });
    }

    window.addEventListener('keydown', e => {
      if (e.ctrlKey && e.shiftKey && (e.key === 'A' || e.key === 'a')) {
        e.preventDefault();
        openAdminModal();
      }
    });

    if (openImmediately) {
      setTimeout(openAdminModal, 350);
    }
  }

  window.initPortfolioAnalytics = function initPortfolioAnalytics() {
    // 1. Sempre avalia ?admin / ?ignore ANTES de registrar qualquer visita
    const { skipTracking, openModal } = handleAdminUrlParams();

    // 2. Captura e normaliza ?ref / utm_source logo na carga
    resolveSourceInfo();

    // 3. Registra visita somente se não for admin/ignore/bot
    if (!skipTracking) {
      trackInitialVisit();
    }

    bindClickTracking();
    bindAdminTriggers(openModal);
    showCookieNoticeIfNeeded();
  };
})();
