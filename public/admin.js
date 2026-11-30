(() => {
  const loginView = document.getElementById('loginView');
  const dashboardView = document.getElementById('dashboardView');
  const loginForm = document.getElementById('loginForm');
  const passwordInput = document.getElementById('passwordInput');
  const loginError = document.getElementById('loginError');
  const adminStoreName = document.getElementById('adminStoreName');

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

  let allOrders = [];
  let currentFilter = 'all';
  let pollTimer = null;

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
    clearInterval(pollTimer);
    pollTimer = setInterval(fetchOrders, 20000);
  }

  function showLogin() {
    clearInterval(pollTimer);
    dashboardView.hidden = true;
    loginView.hidden = false;
    passwordInput.focus();
  }

  async function checkAuth() {
    try {
      const res = await fetch('/api/admin/me');
      const data = await res.json();
      if (data.storeName) {
        adminStoreName.textContent = `لوحة طلبات • ${data.storeName}`;
      }
      if (data.authenticated) {
        showDashboard();
      } else {
        showLogin();
      }
    } catch {
      showLogin();
    }
  }

  async function fetchOrders() {
    try {
      const res = await fetch('/api/admin/orders');
      if (res.status === 401) {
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

      const imageBlock = order.imageUrl
        ? `
          <div class="order-thumb-wrap">
            <img
              src="${order.imageUrl}"
              alt="صورة الطلب #${order.id}"
              class="order-thumb"
              data-full="${order.imageUrl}"
            />
            <small style="color:#667781;font-size:11.5px;">اضغط للتكبير</small>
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
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        fetchOrders();
      }
    } catch (err) {
      console.error('Failed to update status:', err);
    }
  }

  async function deleteOrder(id) {
    if (!confirm(`هل أنت متأكد من حذف الطلب رقم #${id}؟`)) return;
    try {
      const res = await fetch(`/api/admin/orders/${id}`, { method: 'DELETE' });
      if (res.ok) {
        fetchOrders();
      }
    } catch (err) {
      console.error('Failed to delete order:', err);
    }
  }

  // Event Listeners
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
      passwordInput.value = '';
      showDashboard();
    } catch {
      loginError.textContent = 'تعذر الاتصال بالسيرفر.';
      loginError.hidden = false;
    }
  });

  logoutBtn.addEventListener('click', async () => {
    await fetch('/api/admin/logout', { method: 'POST' });
    showLogin();
  });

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

    // Automatically mark 'new' order as 'contacted' when admin clicks WhatsApp link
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

  checkAuth();
})();
