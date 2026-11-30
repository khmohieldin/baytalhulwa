(() => {
  const TOKEN_KEY = 'wa_admin_token_v1';
  const adminTrigger = document.getElementById('adminTrigger');
  const adminOverlay = document.getElementById('adminOverlay');
  const loginView = document.getElementById('loginView');
  const dashboardView = document.getElementById('dashboardView');
  const loginForm = document.getElementById('loginForm');
  const passwordInput = document.getElementById('passwordInput');
  const loginError = document.getElementById('loginError');
  const adminStoreName = document.getElementById('adminStoreName');

  const closeAdminFromLogin = document.getElementById('closeAdminFromLogin');
  const closeAdminBtn = document.getElementById('closeAdminBtn');
  const refreshBtn = document.getElementById('refreshBtn');
  const logoutBtn = document.getElementById('logoutBtn');
  const postTagInput = document.getElementById('postTagInput');
  const generatedLink = document.getElementById('generatedLink');
  const copyLinkBtn = document.getElementById('copyLinkBtn');

  const statTotal = document.getElementById('statTotal');
  const statNew = document.getElementById('statNew');
  const statContacted = document.getElementById('statContacted');
  const statCompleted = document.getElementById('statCompleted');

  const filterTabs = document.getElementById('filterTabs');
  const searchInput = document.getElementById('searchInput');
  const ordersList = document.getElementById('ordersList');
  const emptyState = document.getElementById('emptyState');

  const lightbox = document.getElementById('lightbox');
  const lightboxImg = document.getElementById('lightboxImg');
  const lightboxDownload = document.getElementById('lightboxDownload');
  const closeLightbox = document.getElementById('closeLightbox');

  // Section tabs & Settings elements
  const navBtns = document.querySelectorAll('.admin-nav-btn');
  const ordersSection = document.getElementById('ordersSection');
  const settingsSection = document.getElementById('settingsSection');
  const settingsForm = document.getElementById('settingsForm');
  const setStoreName = document.getElementById('setStoreName');
  const setStoreSubtitle = document.getElementById('setStoreSubtitle');
  const setWelcomeMessage = document.getElementById('setWelcomeMessage');
  const setAskPhoneMessage = document.getElementById('setAskPhoneMessage');
  const setAskDetailsMessage = document.getElementById('setAskDetailsMessage');
  const setAskPhotoMessage = document.getElementById('setAskPhotoMessage');
  const setClosingMessage = document.getElementById('setClosingMessage');
  const setWhatsappGreeting = document.getElementById('setWhatsappGreeting');
  const setSoundcloudUrl = document.getElementById('setSoundcloudUrl');
  const setSoundcloudDuration = document.getElementById('setSoundcloudDuration');
  const actionLinksList = document.getElementById('actionLinksList');
  const addActionLinkBtn = document.getElementById('addActionLinkBtn');
  const extraRepliesList = document.getElementById('extraRepliesList');
  const addExtraReplyBtn = document.getElementById('addExtraReplyBtn');
  const settingsStatus = document.getElementById('settingsStatus');

  let allOrders = [];
  let currentFilter = 'all';
  let pollTimer = null;

  // --- Secret 5-tap trigger on store name ---
  let tapCount = 0;
  let tapResetTimer = null;

  if (adminTrigger) {
    adminTrigger.addEventListener('click', () => {
      tapCount += 1;
      clearTimeout(tapResetTimer);
      if (tapCount >= 5) {
        tapCount = 0;
        openAdminOverlay();
      } else {
        tapResetTimer = setTimeout(() => {
          tapCount = 0;
        }, 2500);
      }
    });
  }

  function getSavedToken() {
    try {
      return localStorage.getItem(TOKEN_KEY) || '';
    } catch {
      return '';
    }
  }

  function setSavedToken(token) {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      // ignore storage errors
    }
  }

  function authHeaders(extra = {}) {
    const token = getSavedToken();
    return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
  }

  function withTokenParam(url) {
    if (!url) return null;
    const token = getSavedToken();
    if (!token) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}t=${encodeURIComponent(token)}`;
  }

  function openAdminOverlay() {
    adminOverlay.hidden = false;
    checkAuth();
  }

  function closeAdminOverlay() {
    clearInterval(pollTimer);
    lightbox.hidden = true;
    adminOverlay.hidden = true;
  }

  function updateGeneratedLink() {
    const base = `${window.location.origin}/`;
    const tag = postTagInput.value.trim();
    generatedLink.value = tag ? `${base}?post=${encodeURIComponent(tag)}` : base;
  }

  function formatDate(iso) {
    try {
      return new Date(iso).toLocaleString('ar-EG', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showDashboard() {
    loginView.hidden = true;
    dashboardView.hidden = false;
    updateGeneratedLink();
    fetchOrders();
    fetchSettings();
    clearInterval(pollTimer);
    pollTimer = setInterval(fetchOrders, 20000);
  }

  function showLogin() {
    clearInterval(pollTimer);
    dashboardView.hidden = true;
    loginView.hidden = false;
    setTimeout(() => passwordInput.focus(), 50);
  }

  async function checkAuth() {
    try {
      const res = await fetch('/api/admin/me', { headers: authHeaders() });
      const data = await res.json();
      if (data.storeName) {
        adminStoreName.textContent = `لوحة طلبات • ${data.storeName}`;
      }
      if (data.authenticated) {
        showDashboard();
      } else {
        setSavedToken('');
        showLogin();
      }
    } catch {
      showLogin();
    }
  }

  // --- Orders ---
  async function fetchOrders() {
    try {
      const res = await fetch('/api/admin/orders', { headers: authHeaders() });
      if (res.status === 401) {
        setSavedToken('');
        showLogin();
        return;
      }
      const data = await res.json();
      if (!data.ok) return;

      allOrders = data.orders || [];
      statTotal.textContent = data.stats.total;
      statNew.textContent = data.stats.newCount;
      statContacted.textContent = data.stats.contactedCount;
      statCompleted.textContent = data.stats.completedCount;

      renderOrders();
    } catch (err) {
      console.error('Failed to fetch orders:', err);
    }
  }

  function renderOrders() {
    const query = searchInput.value.trim().toLowerCase();
    const filtered = allOrders.filter((order) => {
      if (currentFilter !== 'all' && order.status !== currentFilter) return false;
      if (!query) return true;
      return (
        String(order.id).includes(query) ||
        order.name.toLowerCase().includes(query) ||
        order.phone.toLowerCase().includes(query) ||
        order.details.toLowerCase().includes(query) ||
        (order.sourcePost && order.sourcePost.toLowerCase().includes(query))
      );
    });

    ordersList.innerHTML = '';

    if (!filtered.length) {
      emptyState.hidden = false;
      return;
    }
    emptyState.hidden = true;

    for (const order of filtered) {
      const card = document.createElement('article');
      card.className = `order-card status-${order.status}`;

      const postBadge = order.sourcePost
        ? `<span class="post-badge">📌 ${escapeHtml(order.sourcePost)}</span>`
        : '';

      const rawUrls = Array.isArray(order.imageUrls) && order.imageUrls.length
        ? order.imageUrls
        : order.imageUrl
        ? [order.imageUrl]
        : [];

      const imageBlock = rawUrls.length
        ? `
          <div class="order-thumb-wrap">
            <div class="order-thumbs-grid">
              ${rawUrls
                .map((u, idx) => {
                  const secUrl = withTokenParam(u);
                  return `<img src="${secUrl}" alt="صورة ${idx + 1}" class="order-thumb" data-full="${secUrl}" />`;
                })
                .join('')}
            </div>
            <small style="color:#667781;font-size:11.5px;">${rawUrls.length} صورة • اضغط للتكبير</small>
          </div>
        `
        : '';

      card.innerHTML = `
        <div class="order-head">
          <div class="order-id-wrap">
            <span class="order-id">طلب #${order.id}</span>
            <span class="order-time">🕒 ${formatDate(order.createdAt)}</span>
            ${postBadge}
          </div>
          <div class="order-controls">
            <select class="status-select" data-id="${order.id}" aria-label="حالة الطلب">
              <option value="new" ${order.status === 'new' ? 'selected' : ''}>🟡 جديد</option>
              <option value="contacted" ${order.status === 'contacted' ? 'selected' : ''}>🔵 تم التواصل</option>
              <option value="completed" ${order.status === 'completed' ? 'selected' : ''}>🟢 مكتمل</option>
            </select>
            <button type="button" class="btn danger-soft delete-btn" data-id="${order.id}" title="حذف الطلب">🗑️</button>
          </div>
        </div>

        <div class="order-body">
          <div class="order-info">
            <div class="customer-row">
              <span class="customer-name">👤 ${escapeHtml(order.name)}</span>
              <a
                href="${order.whatsappUrl}"
                target="_blank"
                rel="noopener noreferrer"
                class="phone-wa-link wa-trigger"
                data-id="${order.id}"
                data-status="${order.status}"
                title="اضغط لفتح المحادثة مباشرة في واتساب"
              >
                📱 ${escapeHtml(order.phone)}
              </a>
            </div>
            <div class="order-details">${escapeHtml(order.details)}</div>
          </div>
          ${imageBlock}
        </div>

        <div class="order-footer">
          <a
            href="${order.whatsappUrl}"
            target="_blank"
            rel="noopener noreferrer"
            class="btn whatsapp wa-trigger"
            data-id="${order.id}"
            data-status="${order.status}"
          >
            💬 فتح في واتساب والتواصل مع العميل
          </a>
        </div>
      `;

      ordersList.appendChild(card);
    }
  }

  async function updateOrderStatus(id, status) {
    try {
      const res = await fetch(`/api/admin/orders/${id}`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status }),
      });
      if (res.ok) fetchOrders();
    } catch (err) {
      console.error('Failed to update status:', err);
    }
  }

  async function deleteOrder(id) {
    if (!confirm(`هل أنت متأكد من حذف الطلب رقم #${id}؟`)) return;
    try {
      const res = await fetch(`/api/admin/orders/${id}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (res.ok) fetchOrders();
    } catch (err) {
      console.error('Failed to delete order:', err);
    }
  }

  // --- Action Links (Title + URL, shows only clickable Title button in chat) ---
  function addActionLinkRow(title = '', url = '', position = 'end') {
    if (!actionLinksList) return;
    const item = document.createElement('div');
    item.className = 'extra-item';
    item.innerHTML = `
      <div class="extra-item-top">
        <select class="link-pos">
          <option value="end" ${position !== 'start' ? 'selected' : ''}>📍 في نهاية المحادثة (بعد تأكيد الطلب)</option>
          <option value="start" ${position === 'start' ? 'selected' : ''}>📍 في بداية المحادثة</option>
        </select>
        <button type="button" class="btn danger-soft link-del-btn">🗑️ حذف</button>
      </div>
      <input type="text" class="link-title" placeholder="عنوان الصفحة أو الزر (مثال: صفحتنا على فيسبوك / قناتنا على واتساب)" />
      <input type="url" class="link-url" dir="ltr" placeholder="https://facebook.com/... أو https://whatsapp.com/channel/..." />
    `;
    item.querySelector('.link-title').value = title;
    item.querySelector('.link-url').value = url;
    item.querySelector('.link-del-btn').addEventListener('click', () => item.remove());
    actionLinksList.appendChild(item);
  }

  // --- Settings & Custom Replies ---
  function addExtraReplyRow(position = 'end', text = '') {
    const item = document.createElement('div');
    item.className = 'extra-item';
    item.innerHTML = `
      <div class="extra-item-top">
        <select class="extra-pos">
          <option value="end" ${position !== 'start' ? 'selected' : ''}>📍 في نهاية المحادثة (بعد تأكيد الطلب)</option>
          <option value="start" ${position === 'start' ? 'selected' : ''}>📍 في بداية المحادثة (قبل الترحيب)</option>
        </select>
        <button type="button" class="btn danger-soft extra-del-btn">🗑️ حذف</button>
      </div>
      <textarea class="extra-text" rows="2" placeholder="اكتب نص الرد الإضافي هنا... (يمكنك استخدام {storeName} و {name} و {orderId})"></textarea>
    `;
    item.querySelector('.extra-text').value = text;
    item.querySelector('.extra-del-btn').addEventListener('click', () => item.remove());
    extraRepliesList.appendChild(item);
  }

  async function fetchSettings() {
    try {
      const res = await fetch('/api/admin/settings', { headers: authHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      if (!data.ok || !data.settings) return;
      const s = data.settings;

      setStoreName.value = s.storeName || '';
      setStoreSubtitle.value = s.storeSubtitle || '';
      setWelcomeMessage.value = s.welcomeMessage || '';
      setAskPhoneMessage.value = s.askPhoneMessage || '';
      setAskDetailsMessage.value = s.askDetailsMessage || '';
      setAskPhotoMessage.value = s.askPhotoMessage || '';
      setClosingMessage.value = s.closingMessage || '';
      setWhatsappGreeting.value = s.whatsappGreeting || '';
      if (setSoundcloudUrl) setSoundcloudUrl.value = s.soundcloudUrl || '';
      if (setSoundcloudDuration) setSoundcloudDuration.value = s.soundcloudDurationSec ?? 30;

      if (actionLinksList) {
        actionLinksList.innerHTML = '';
        (s.actionLinks || []).forEach((l) => addActionLinkRow(l.title, l.url, l.position));
      }

      extraRepliesList.innerHTML = '';
      (s.extraReplies || []).forEach((r) => addExtraReplyRow(r.position, r.text));
    } catch (err) {
      console.error('Failed to load settings:', err);
    }
  }

  settingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    settingsStatus.textContent = 'جاري الحفظ...';
    settingsStatus.style.color = '#667781';

    const actionLinks = [];
    if (actionLinksList) {
      actionLinksList.querySelectorAll('.extra-item').forEach((row) => {
        const title = row.querySelector('.link-title').value.trim();
        const url = row.querySelector('.link-url').value.trim();
        const position = row.querySelector('.link-pos').value;
        if (title && url) actionLinks.push({ title, url, position });
      });
    }

    const extraReplies = [];
    extraRepliesList.querySelectorAll('.extra-item').forEach((row) => {
      const text = row.querySelector('.extra-text').value.trim();
      const position = row.querySelector('.extra-pos').value;
      if (text) extraReplies.push({ position, text });
    });

    const payload = {
      storeName: setStoreName.value.trim(),
      storeSubtitle: setStoreSubtitle.value.trim(),
      welcomeMessage: setWelcomeMessage.value.trim(),
      askPhoneMessage: setAskPhoneMessage.value.trim(),
      askDetailsMessage: setAskDetailsMessage.value.trim(),
      askPhotoMessage: setAskPhotoMessage.value.trim(),
      closingMessage: setClosingMessage.value.trim(),
      whatsappGreeting: setWhatsappGreeting.value.trim(),
      soundcloudUrl: setSoundcloudUrl ? setSoundcloudUrl.value.trim() : '',
      soundcloudDurationSec: setSoundcloudDuration ? Number(setSoundcloudDuration.value || 0) : 30,
      extraReplies,
      actionLinks,
    };

    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'تعذر الحفظ.');
      }

      adminStoreName.textContent = `لوحة طلبات • ${data.settings.storeName}`;
      settingsStatus.textContent = '✅ تم حفظ التعديلات بنجاح وتطبيقها فوراً!';
      settingsStatus.style.color = '#16a34a';

      if (typeof window.reloadChatConfig === 'function') {
        window.reloadChatConfig();
      }
      fetchOrders();

      setTimeout(() => {
        settingsStatus.textContent = '';
      }, 3500);
    } catch (err) {
      settingsStatus.textContent = `⚠️ ${err.message}`;
      settingsStatus.style.color = '#dc2626';
    }
  });

  if (addActionLinkBtn) {
    addActionLinkBtn.addEventListener('click', () => addActionLinkRow('', '', 'end'));
  }
  addExtraReplyBtn.addEventListener('click', () => addExtraReplyRow('end', ''));

  // Main Admin Section Switcher
  navBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      navBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const sec = btn.dataset.section;
      ordersSection.hidden = sec !== 'orders';
      settingsSection.hidden = sec !== 'settings';
      if (sec === 'settings') fetchSettings();
    });
  });

  // Auth & General Listeners
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.hidden = true;
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput.value }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        loginError.textContent = data.error || 'كلمة المرور غير صحيحة.';
        loginError.hidden = false;
        return;
      }
      if (data.token) setSavedToken(data.token);
      passwordInput.value = '';
      showDashboard();
    } catch {
      loginError.textContent = 'تعذر الاتصال بالسيرفر.';
      loginError.hidden = false;
    }
  });

  logoutBtn.addEventListener('click', async () => {
    setSavedToken('');
    await fetch('/api/admin/logout', { method: 'POST', headers: authHeaders() }).catch(() => {});
    showLogin();
  });

  closeAdminFromLogin.addEventListener('click', closeAdminOverlay);
  closeAdminBtn.addEventListener('click', closeAdminOverlay);
  refreshBtn.addEventListener('click', fetchOrders);
  postTagInput.addEventListener('input', updateGeneratedLink);

  copyLinkBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(generatedLink.value);
      const oldText = copyLinkBtn.textContent;
      copyLinkBtn.textContent = '✅ تم النسخ!';
      setTimeout(() => {
        copyLinkBtn.textContent = oldText;
      }, 1800);
    } catch {
      generatedLink.select();
      document.execCommand('copy');
    }
  });

  filterTabs.addEventListener('click', (e) => {
    const btn = e.target.closest('.tab');
    if (!btn) return;
    filterTabs.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    btn.classList.add('active');
    currentFilter = btn.dataset.filter;
    renderOrders();
  });

  searchInput.addEventListener('input', renderOrders);

  ordersList.addEventListener('change', (e) => {
    if (e.target.classList.contains('status-select')) {
      updateOrderStatus(e.target.dataset.id, e.target.value);
    }
  });

  ordersList.addEventListener('click', (e) => {
    const delBtn = e.target.closest('.delete-btn');
    if (delBtn) {
      deleteOrder(delBtn.dataset.id);
      return;
    }

    const thumb = e.target.closest('.order-thumb');
    if (thumb) {
      lightboxImg.src = thumb.dataset.full;
      lightboxDownload.href = thumb.dataset.full;
      lightbox.hidden = false;
      return;
    }

    const waTrigger = e.target.closest('.wa-trigger');
    if (waTrigger && waTrigger.dataset.status === 'new') {
      updateOrderStatus(waTrigger.dataset.id, 'contacted');
    }
  });

  closeLightbox.addEventListener('click', () => {
    lightbox.hidden = true;
    lightboxImg.src = '';
  });

  lightbox.addEventListener('click', (e) => {
    if (e.target === lightbox) {
      lightbox.hidden = true;
      lightboxImg.src = '';
    }
  });
})();
