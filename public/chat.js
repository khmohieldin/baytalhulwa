(() => {
  const MAX_IMAGES = 5;

  const chatMessages = document.getElementById('chatMessages');
  const messageInput = document.getElementById('messageInput');
  const sendBtn = document.getElementById('sendBtn');
  const attachBtn = document.getElementById('attachBtn');
  const imageInput = document.getElementById('imageInput');
  const quickActions = document.getElementById('quickActions');
  const imagePreviewBar = document.getElementById('imagePreviewBar');
  const restartBtn = document.getElementById('restartBtn');
  const storeNameEl = document.getElementById('storeName');
  const storeSubtitleEl = document.getElementById('storeSubtitle');
  const audioToggleBtn = document.getElementById('audioToggleBtn');
  const scPlayerHost = document.getElementById('scPlayerHost');
  const avatarTrigger = document.getElementById('avatarTrigger');
  const avatarModal = document.getElementById('avatarModal');
  const avatarModalName = document.getElementById('avatarModalName');
  const closeAvatarModal = document.getElementById('closeAvatarModal');

  if (avatarTrigger && avatarModal) {
    avatarTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      if (avatarModalName) avatarModalName.textContent = chatConfig.storeName;
      avatarModal.hidden = false;
    });
    if (closeAvatarModal) {
      closeAvatarModal.addEventListener('click', () => {
        avatarModal.hidden = true;
      });
    }
    avatarModal.addEventListener('click', (e) => {
      if (e.target === avatarModal) avatarModal.hidden = true;
    });
  }

  let scWidget = null;
  let scCurrentUrl = '';
  let scPlaying = false;
  let scUserPaused = false;
  let scAutoStopped = false;
  let scReady = false;
  let scUnlockBound = false;
  let scStopTimer = null;
  let scFadeTimer = null;

  function clearScTimers() {
    clearTimeout(scStopTimer);
    clearInterval(scFadeTimer);
    scStopTimer = null;
    scFadeTimer = null;
  }

  function scheduleAutoStop() {
    if (scStopTimer) return;
    const durationSec = Number(chatConfig.soundcloudDurationSec ?? 30);
    if (!Number.isFinite(durationSec) || durationSec <= 0) return; // 0 = no auto-stop

    const fadeMs = durationSec >= 4 ? 2000 : 0;
    const waitMs = Math.max(500, durationSec * 1000 - fadeMs);

    scStopTimer = setTimeout(() => {
      if (!scWidget || !scPlaying) return;
      if (fadeMs === 0) {
        scAutoStopped = true;
        scUserPaused = true;
        try { scWidget.pause(); } catch {}
        if (audioToggleBtn) audioToggleBtn.textContent = '🔇';
        return;
      }
      let vol = 80;
      scFadeTimer = setInterval(() => {
        vol = Math.max(0, vol - 10);
        try {
          scWidget.setVolume(vol);
        } catch {
          // ignore
        }
        if (vol <= 0) {
          clearInterval(scFadeTimer);
          scFadeTimer = null;
          scAutoStopped = true;
          scUserPaused = true;
          try {
            scWidget.pause();
          } catch {
            // ignore
          }
          if (audioToggleBtn) audioToggleBtn.textContent = '🔇';
        }
      }, 250);
    }, waitMs);
  }

  function tryStartSoundCloud() {
    if (!scWidget || scPlaying || scUserPaused || scAutoStopped) return;
    try {
      scWidget.setVolume(80);
      scWidget.play();
    } catch {
      // ignore autoplay block until next gesture
    }
  }

  function setupSoundCloud(url) {
    const cleanUrl = String(url || '').trim();
    if (!cleanUrl) {
      clearScTimers();
      scCurrentUrl = '';
      scWidget = null;
      scPlaying = false;
      scReady = false;
      if (scPlayerHost) scPlayerHost.innerHTML = '';
      if (audioToggleBtn) audioToggleBtn.hidden = true;
      return;
    }

    if (cleanUrl === scCurrentUrl && scWidget) return;
    clearScTimers();
    scCurrentUrl = cleanUrl;
    scUserPaused = false;
    scAutoStopped = false;
    scReady = false;

    if (audioToggleBtn) {
      audioToggleBtn.hidden = false;
      audioToggleBtn.textContent = '🔊';
    }

    if (!scPlayerHost) return;
    const iframe = document.createElement('iframe');
    iframe.width = '100%';
    iframe.height = '166';
    iframe.allow = 'autoplay; encrypted-media';
    iframe.scrolling = 'no';
    iframe.frameBorder = 'no';
    iframe.src = `https://w.soundcloud.com/player/?url=${encodeURIComponent(
      cleanUrl
    )}&auto_play=true&hide_related=true&show_comments=false&show_user=false&show_reposts=false&show_teaser=false&visual=false`;

    scPlayerHost.innerHTML = '';
    scPlayerHost.appendChild(iframe);

    if (window.SC && typeof window.SC.Widget === 'function') {
      scWidget = window.SC.Widget(iframe);
      scWidget.bind(window.SC.Widget.Events.READY, () => {
        scReady = true;
        tryStartSoundCloud();
      });
      scWidget.bind(window.SC.Widget.Events.PLAY, () => {
        scPlaying = true;
        if (audioToggleBtn) audioToggleBtn.textContent = '🔊';
        if (!scAutoStopped) {
          scheduleAutoStop();
        }
      });
      scWidget.bind(window.SC.Widget.Events.PAUSE, () => {
        scPlaying = false;
        if ((scUserPaused || scAutoStopped) && audioToggleBtn) {
          audioToggleBtn.textContent = '🔇';
        }
      });
      scWidget.bind(window.SC.Widget.Events.FINISH, () => {
        clearScTimers();
        scPlaying = false;
        scAutoStopped = true;
        if (audioToggleBtn) audioToggleBtn.textContent = '🔇';
      });

      if (!scUnlockBound) {
        scUnlockBound = true;
        const onUserGesture = () => {
          if (scReady && !scPlaying && !scUserPaused && !scAutoStopped) {
            tryStartSoundCloud();
          }
        };
        document.addEventListener('touchstart', onUserGesture, { passive: true });
        document.addEventListener('pointerdown', onUserGesture, { passive: true });
        document.addEventListener('click', onUserGesture, { passive: true });
        document.addEventListener('keydown', onUserGesture, { passive: true });
      }
    }
  }

  if (audioToggleBtn) {
    audioToggleBtn.addEventListener('click', () => {
      if (!scWidget) return;
      if (scPlaying) {
        clearScTimers();
        scUserPaused = true;
        scWidget.pause();
      } else {
        clearScTimers();
        scUserPaused = false;
        scAutoStopped = false;
        scWidget.setVolume(80);
        scWidget.play();
      }
    });
  }

  const urlParams = new URLSearchParams(window.location.search);
  const sourcePost = (urlParams.get('post') || urlParams.get('ref') || '').trim();

  let chatConfig = {
    storeName: 'بيت الحلوة',
    storeSubtitle: 'متصل الآن • نرد فوراً',
    welcomeMessage:
      'أهلاً وسهلاً بك في {storeName}! 👋\nيسعدنا استقبال طلبك والتواصل معك على واتساب.\n\nلتسجيل طلبك في ثواني، من فضلك اكتب اسمك الكريم:',
    askPhoneMessage:
      'أهلاً بك يا {name} 👋\nمن فضلك اكتب رقم تليفونك (يفضل عليه واتساب) عشان نتواصل معك بسهولة:',
    askDetailsMessage:
      'تمام جداً 👍\nدلوقتي اكتب تفاصيل طلبك بالكامل (اسم المنتج، اللون أو المقاس، الكمية، أو أي ملاحظات):',
    askPhotoMessage:
      'لو عندك صور للطلب أو المنتج ابعتها دلوقتي (بحد أقصى 5 صور) 📷\nولو مفيش صور اضغط على "تخطي بدون صور".',
    closingMessage:
      '🎉 تم استلام طلبك بنجاح في {storeName}!\nرقم الطلب: #{orderId}\n\nسيتواصل معك فريقنا قريباً على واتساب من خلال الرقم الذي أدخلته. شكراً لتواصلك معنا يا {name}!',
    extraReplies: [],
  };

  let step = 'name'; // name -> phone -> details -> photo -> confirm -> done
  let isBusy = false;

  const orderData = {
    name: '',
    phone: '',
    details: '',
    images: [], // array of { file, previewUrl }
  };

  function getTimeNow() {
    return new Date().toLocaleTimeString('ar-EG', {
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function normalizeArabicDigits(str) {
    return String(str || '')
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  }

  function getFirstName(fullName) {
    const clean = String(fullName || '').trim();
    if (!clean) return '';
    const parts = clean.split(/\s+/);
    if (parts[0] === 'عبد' && parts[1]) {
      return `${parts[0]} ${parts[1]}`;
    }
    return parts[0];
  }

  function formatTemplate(tpl, vars = {}) {
    return String(tpl || '')
      .replace(/\{storeName\}/g, vars.storeName ?? chatConfig.storeName)
      .replace(/\{name\}/g, vars.name ?? getFirstName(orderData.name))
      .replace(/\{orderId\}/g, vars.orderId ?? '')
      .replace(/\{details\}/g, vars.details ?? orderData.details);
  }

  function scrollToBottom() {
    requestAnimationFrame(() => {
      chatMessages.scrollTop = chatMessages.scrollHeight;
    });
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function linkifyText(str) {
    const escaped = escapeHtml(str);
    return escaped.replace(
      /(https?:\/\/[^\s<]+)/gi,
      (url) =>
        `<a href="${url}" target="_blank" rel="external noopener noreferrer" class="wa-inline-link">${url}</a>`
    );
  }

  function getLinkBrand(url) {
    const u = String(url || '').toLowerCase();
    if (u.includes('whatsapp.com') || u.includes('wa.me')) {
      return { cls: 'wa-brand-whatsapp', icon: '💬' };
    }
    if (u.includes('facebook.com') || u.includes('fb.com') || u.includes('fb.me')) {
      return { cls: 'wa-brand-facebook', icon: '📘' };
    }
    if (u.includes('instagram.com')) {
      return { cls: 'wa-brand-instagram', icon: '📸' };
    }
    if (u.includes('tiktok.com')) {
      return { cls: 'wa-brand-tiktok', icon: '🎵' };
    }
    return { cls: '', icon: '🔗' };
  }

  function buildActionLinksHtml(links) {
    const items = links
      .map((item) => {
        const brand = getLinkBrand(item.url);
        const safeTitle = escapeHtml(item.title);
        const safeUrl = escapeHtml(item.url);
        return `<a href="${safeUrl}" target="_blank" rel="external noopener noreferrer" class="wa-cta-link ${brand.cls}"><span>${brand.icon}</span><span>${safeTitle}</span></a>`;
      })
      .join('');
    return `<div class="wa-links-card">${items}</div>`;
  }

  function addMessage({ sender, text = '', html = '', imageUrls = [] }) {
    const bubble = document.createElement('div');
    bubble.className = `wa-msg ${sender}`;

    if (Array.isArray(imageUrls) && imageUrls.length > 0) {
      const grid = document.createElement('div');
      grid.className = `wa-msg-gallery count-${Math.min(imageUrls.length, 5)}`;
      for (const url of imageUrls) {
        const img = document.createElement('img');
        img.src = url;
        img.alt = 'صورة الطلب';
        img.className = 'wa-msg-image';
        grid.appendChild(img);
      }
      bubble.appendChild(grid);
    }

    if (html) {
      const content = document.createElement('div');
      content.innerHTML = html;
      bubble.appendChild(content);
    } else if (text) {
      const content = document.createElement('div');
      if (sender === 'bot') {
        content.innerHTML = linkifyText(text);
      } else {
        content.textContent = text;
      }
      bubble.appendChild(content);
    }

    const meta = document.createElement('div');
    meta.className = 'wa-msg-meta';
    meta.innerHTML = `<span>${getTimeNow()}</span>${
      sender === 'user' ? '<span class="wa-ticks">✓✓</span>' : ''
    }`;
    bubble.appendChild(meta);

    chatMessages.appendChild(bubble);
    scrollToBottom();
    return bubble;
  }

  function computeHumanTypingDelay(payload) {
    const rawText = payload.text
      ? String(payload.text)
      : payload.html
      ? String(payload.html).replace(/<[^>]+>/g, ' ')
      : '';
    const charCount = rawText.replace(/\s+/g, ' ').trim().length;
    // Realistic human WhatsApp typing (~55ms per character + natural variation, 2.2s to 8.5s)
    const baseMs = 1700 + charCount * 55;
    const jitter = Math.floor(Math.random() * 800) - 250;
    return Math.max(2200, Math.min(8500, baseMs + jitter));
  }

  function botReply(payload, customDelay = null) {
    return new Promise((resolve) => {
      const readPause = 1000 + Math.floor(Math.random() * 800); // 1.0s - 1.8s natural reading pause
      const typingDuration =
        typeof customDelay === 'number' && customDelay > 0
          ? customDelay
          : computeHumanTypingDelay(payload);

      setTimeout(() => {
        storeSubtitleEl.textContent = 'يكتب الآن...';
        const typingBubble = document.createElement('div');
        typingBubble.className = 'wa-msg bot';
        typingBubble.innerHTML =
          '<div class="wa-typing"><span></span><span></span><span></span></div>';
        chatMessages.appendChild(typingBubble);
        scrollToBottom();

        setTimeout(() => {
          typingBubble.remove();
          storeSubtitleEl.textContent = chatConfig.storeSubtitle;
          addMessage({ sender: 'bot', ...payload });
          resolve();
        }, typingDuration);
      }, readPause);
    });
  }

  function setQuickActions(buttons = []) {
    quickActions.innerHTML = '';
    if (!buttons.length) {
      quickActions.hidden = true;
      return;
    }
    for (const btn of buttons) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `wa-quick-btn ${btn.variant || 'secondary'}`;
      el.textContent = btn.label;
      el.addEventListener('click', btn.onClick);
      quickActions.appendChild(el);
    }
    quickActions.hidden = false;
    scrollToBottom();
  }

  function autoResizeInput() {
    messageInput.style.height = 'auto';
    messageInput.style.height = `${Math.min(messageInput.scrollHeight, 135)}px`;
  }

  function setInputState({ placeholder, type = 'text', disabled = false }) {
    messageInput.placeholder = placeholder;
    messageInput.setAttribute('inputmode', type === 'tel' ? 'tel' : 'text');
    messageInput.disabled = disabled;
    sendBtn.disabled = disabled;
    autoResizeInput();
    if (!disabled) {
      messageInput.focus();
    }
  }

  function clearPendingImages() {
    for (const item of orderData.images) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    }
    orderData.images = [];
    imageInput.value = '';
    renderImagePreviewBar();
  }

  function renderImagePreviewBar() {
    if (!orderData.images.length) {
      imagePreviewBar.innerHTML = '';
      imagePreviewBar.hidden = true;
      return;
    }

    imagePreviewBar.hidden = false;
    imagePreviewBar.innerHTML = `
      <div class="wa-multi-preview-header">
        <span>الصور المختارة (${orderData.images.length} / ${MAX_IMAGES})</span>
        <button type="button" class="wa-clear-all-btn" id="clearAllImgsBtn">مسح الكل</button>
      </div>
      <div class="wa-multi-preview-strip">
        ${orderData.images
          .map(
            (img, idx) => `
          <div class="wa-thumb-chip">
            <img src="${img.previewUrl}" alt="صورة ${idx + 1}" />
            <button type="button" class="wa-chip-remove" data-idx="${idx}" aria-label="حذف">✕</button>
          </div>
        `
          )
          .join('')}
      </div>
    `;

    const clearBtn = document.getElementById('clearAllImgsBtn');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        clearPendingImages();
        if (step === 'photo') renderPhotoStepActions();
      });
    }

    imagePreviewBar.querySelectorAll('.wa-chip-remove').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx);
        const [removed] = orderData.images.splice(idx, 1);
        if (removed && removed.previewUrl) URL.revokeObjectURL(removed.previewUrl);
        renderImagePreviewBar();
        if (step === 'photo') renderPhotoStepActions();
      });
    });
  }

  function renderPhotoStepActions() {
    const count = orderData.images.length;
    const btns = [];

    if (count > 0) {
      btns.push({
        label: `✅ متابعة بالصور (${count})`,
        variant: 'primary',
        onClick: proceedWithSelectedPhotos,
      });
    }

    if (count < MAX_IMAGES) {
      btns.push({
        label: count === 0 ? `📷 إرفاق صور الطلب (حتى ${MAX_IMAGES})` : `➕ إضافة صور (${count}/${MAX_IMAGES})`,
        variant: count === 0 ? 'primary' : 'secondary',
        onClick: () => imageInput.click(),
      });
    }

    btns.push({
      label: '⏭️ تخطي بدون صور',
      variant: 'secondary',
      onClick: async () => {
        clearPendingImages();
        setQuickActions([]);
        addMessage({ sender: 'user', text: 'تخطي بدون صور' });
        await showReviewStep();
      },
    });

    setQuickActions(btns);
  }

  async function proceedWithSelectedPhotos() {
    if (!orderData.images.length) return;
    const caption = messageInput.value.trim();
    if (caption) {
      orderData.details = `${orderData.details}\nملاحظة مع الصور: ${caption}`;
      messageInput.value = '';
    }
    imagePreviewBar.hidden = true;
    setQuickActions([]);
    addMessage({
      sender: 'user',
      imageUrls: orderData.images.map((i) => i.previewUrl),
      text: caption || `صور الطلب (${orderData.images.length}) 📷`,
    });
    await showReviewStep();
  }

  async function showReviewStep() {
    step = 'confirm';
    setInputState({
      placeholder: 'اضغط على تأكيد وإرسال الطلب بالأسفل...',
      disabled: true,
    });

    const imgCount = orderData.images.length;
    const summaryHtml = `
      <div>ممتاز! راجع بيانات طلبك قبل الإرسال:</div>
      <div class="wa-summary-card">
        <div><strong>الاسم:</strong> ${escapeHtml(orderData.name)}</div>
        <div><strong>رقم التليفون:</strong> <span dir="ltr">${escapeHtml(orderData.phone)}</span></div>
        <div><strong>تفاصيل الطلب:</strong> ${escapeHtml(orderData.details)}</div>
        <div><strong>صور الطلب:</strong> ${imgCount > 0 ? `تم إرفاق ${imgCount} صورة ✅` : 'بدون صور'}</div>
      </div>
    `;

    await botReply({ html: summaryHtml });

    setQuickActions([
      {
        label: '✅ تأكيد وإرسال الطلب',
        variant: 'primary',
        onClick: submitOrder,
      },
      {
        label: '🔄 تعديل من البداية',
        variant: 'secondary',
        onClick: startConversation,
      },
    ]);
  }

  async function submitOrder() {
    if (isBusy) return;
    isBusy = true;
    setQuickActions([]);

    addMessage({ sender: 'user', text: 'تأكيد وإرسال الطلب ✅' });

    const formData = new FormData();
    formData.append('name', orderData.name);
    formData.append('phone', orderData.phone);
    formData.append('details', orderData.details);
    if (sourcePost) {
      formData.append('sourcePost', sourcePost);
    }
    for (const img of orderData.images.slice(0, MAX_IMAGES)) {
      formData.append('images', img.file);
    }

    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'تعذر إرسال الطلب.');
      }

      step = 'done';
      const closingText = formatTemplate(chatConfig.closingMessage, {
        name: orderData.name,
        orderId: String(data.order.id),
      });
      await botReply({ text: closingText });

      // Send any admin-configured closing extra replies (with full name)
      const endExtras = (chatConfig.extraReplies || []).filter((r) => r.position === 'end');
      for (const extra of endExtras) {
        await botReply({
          text: formatTemplate(extra.text, {
            name: orderData.name,
            orderId: String(data.order.id),
          }),
        });
      }

      // Send any admin-configured closing action link buttons (title only, opens native app!)
      const endLinks = (chatConfig.actionLinks || []).filter((l) => l.position !== 'start');
      if (endLinks.length > 0) {
        await botReply({ html: buildActionLinksHtml(endLinks) }, 1400);
      }

      setQuickActions([
        {
          label: '➕ إرسال طلب جديد',
          variant: 'primary',
          onClick: startConversation,
        },
      ]);
    } catch (err) {
      await botReply(
        {
          text: `⚠️ عذراً، لم يتم إرسال الطلب: ${err.message}\nيمكنك المحاولة مرة أخرى الآن.`,
        },
        400
      );
      setQuickActions([
        {
          label: '🔁 إعادة محاولة الإرسال',
          variant: 'primary',
          onClick: submitOrder,
        },
        {
          label: '🔄 بدء من جديد',
          variant: 'secondary',
          onClick: startConversation,
        },
      ]);
    } finally {
      isBusy = false;
    }
  }

  async function handleSend() {
    if (isBusy) return;

    if (step === 'photo' && orderData.images.length > 0) {
      await proceedWithSelectedPhotos();
      return;
    }

    const text = messageInput.value.trim();
    if (!text) return;

    messageInput.value = '';
    autoResizeInput();
    addMessage({ sender: 'user', text });

    if (step === 'name') {
      if (text.length < 2) {
        await botReply({ text: 'يرجى كتابة اسمك بشكل واضح (حرفين على الأقل).' }, 350);
        return;
      }
      orderData.name = text;
      step = 'phone';
      setInputState({
        placeholder: 'مثال: 01012345678',
        type: 'tel',
      });
      await botReply({ text: formatTemplate(chatConfig.askPhoneMessage) });
      return;
    }

    if (step === 'phone') {
      const normalized = normalizeArabicDigits(text);
      const digits = normalized.replace(/\D/g, '');
      if (digits.length < 8 || digits.length > 16) {
        await botReply({
          text: 'الرقم غير مكتمل أو غير صحيح 🤔\nمن فضلك اكتب رقم التليفون صحيح (مثال: 01012345678).',
        });
        return;
      }
      orderData.phone = normalized;
      step = 'details';
      setInputState({
        placeholder: 'اكتب تفاصيل طلبك (المنتج، الكمية، العنوان...)',
        type: 'text',
      });
      await botReply({ text: formatTemplate(chatConfig.askDetailsMessage) });
      return;
    }

    if (step === 'details') {
      if (text.length < 2) {
        await botReply({ text: 'يرجى كتابة تفاصيل الطلب حتى نتمكن من مساعدتك.' }, 350);
        return;
      }
      orderData.details = text;
      step = 'photo';
      setInputState({
        placeholder: 'اضغط على الكاميرا لاختيار حتى 5 صور أو اختر تخطي...',
        type: 'text',
      });
      await botReply({ text: formatTemplate(chatConfig.askPhotoMessage) });
      renderPhotoStepActions();
      return;
    }

    if (step === 'photo') {
      orderData.details = `${orderData.details}\n${text}`;
      setQuickActions([]);
      await showReviewStep();
    }
  }

  function compressImageIfNeeded(file) {
    return new Promise((resolve) => {
      if (!file || file.type === 'image/gif') return resolve(file);
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const maxDim = 1024;
        let { width, height } = img;
        if (width <= maxDim && height <= maxDim && file.size <= 700 * 1024) {
          return resolve(file);
        }
        if (width > height && width > maxDim) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else if (height > maxDim) {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (!blob) return resolve(file);
            resolve(new File([blob], `order-photo-${Date.now()}.jpg`, { type: 'image/jpeg' }));
          },
          'image/jpeg',
          0.78
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(file);
      };
      img.src = url;
    });
  }

  async function handleImageSelected() {
    const selectedFiles = Array.from(imageInput.files || []);
    imageInput.value = '';
    if (!selectedFiles.length) return;

    const remainingSlots = MAX_IMAGES - orderData.images.length;
    if (remainingSlots <= 0) {
      alert(`الحد الأقصى هو ${MAX_IMAGES} صور فقط في الطلب الواحد.`);
      return;
    }

    if (selectedFiles.length > remainingSlots) {
      alert(`يمكنك إرفاق بحد أقصى ${MAX_IMAGES} صور فقط. سيتم إضافة أول ${remainingSlots} صور.`);
    }

    const filesToProcess = selectedFiles.slice(0, remainingSlots);
    for (const rawFile of filesToProcess) {
      if (!rawFile.type.startsWith('image/')) continue;
      const compressed = await compressImageIfNeeded(rawFile);
      if (compressed.size > 4 * 1024 * 1024) continue;
      orderData.images.push({
        file: compressed,
        previewUrl: URL.createObjectURL(compressed),
      });
    }

    renderImagePreviewBar();
    if (step === 'photo') {
      renderPhotoStepActions();
    }
  }

  async function startConversation() {
    isBusy = false;
    step = 'name';
    orderData.name = '';
    orderData.phone = '';
    orderData.details = '';
    clearPendingImages();
    setQuickActions([]);

    chatMessages.querySelectorAll('.wa-msg').forEach((el) => el.remove());

    setInputState({
      placeholder: 'اكتب اسمك هنا...',
      type: 'text',
      disabled: false,
    });

    const startExtras = (chatConfig.extraReplies || []).filter((r) => r.position === 'start');
    for (const extra of startExtras) {
      await botReply({ text: formatTemplate(extra.text) });
    }

    const startLinks = (chatConfig.actionLinks || []).filter((l) => l.position === 'start');
    if (startLinks.length > 0) {
      await botReply({ html: buildActionLinksHtml(startLinks) }, 1300);
    }

    const baseWelcome = formatTemplate(chatConfig.welcomeMessage);
    const welcomeText = sourcePost
      ? `📌 بخصوص: (${sourcePost})\n\n${baseWelcome}`
      : baseWelcome;

    await botReply({ text: welcomeText });
  }

  async function loadConfig() {
    try {
      const res = await fetch('/api/config');
      const data = await res.json();
      if (data.ok) {
        chatConfig = { ...chatConfig, ...data };
        storeNameEl.textContent = chatConfig.storeName;
        storeSubtitleEl.textContent = chatConfig.storeSubtitle;
        document.title = `${chatConfig.storeName} • محادثة الطلبات`;
        setupSoundCloud(chatConfig.soundcloudUrl || '');
      }
    } catch {
      // Fallback to defaults
    }
  }

  // Expose live reload hook for Admin Settings save
  window.reloadChatConfig = async () => {
    await loadConfig();
  };

  sendBtn.addEventListener('click', handleSend);
  messageInput.addEventListener('input', autoResizeInput);
  messageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  });
  attachBtn.addEventListener('click', () => {
    if (step === 'done') return;
    imageInput.click();
  });
  imageInput.addEventListener('change', handleImageSelected);
  restartBtn.addEventListener('click', startConversation);

  loadConfig().then(startConversation);
})();
