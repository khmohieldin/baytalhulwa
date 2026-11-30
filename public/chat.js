(() => {
  const chatMessages = document.getElementById('chatMessages');
  const messageInput = document.getElementById('messageInput');
  const sendBtn = document.getElementById('sendBtn');
  const attachBtn = document.getElementById('attachBtn');
  const imageInput = document.getElementById('imageInput');
  const quickActions = document.getElementById('quickActions');
  const imagePreviewBar = document.getElementById('imagePreviewBar');
  const previewThumb = document.getElementById('previewThumb');
  const previewName = document.getElementById('previewName');
  const removePreviewBtn = document.getElementById('removePreviewBtn');
  const restartBtn = document.getElementById('restartBtn');
  const storeNameEl = document.getElementById('storeName');
  const storeSubtitleEl = document.getElementById('storeSubtitle');

  const urlParams = new URLSearchParams(window.location.search);
  const sourcePost = (urlParams.get('post') || urlParams.get('ref') || '').trim();

  let defaultSubtitle = 'متصل الآن • نرد فوراً';
  let step = 'name'; // name -> phone -> details -> photo -> confirm -> done
  let isBusy = false;

  const orderData = {
    name: '',
    phone: '',
    details: '',
    imageFile: null,
    imagePreviewUrl: '',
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

  function scrollToBottom() {
    requestAnimationFrame(() => {
      chatMessages.scrollTop = chatMessages.scrollHeight;
    });
  }

  function addMessage({ sender, text = '', html = '', imageUrl = '' }) {
    const bubble = document.createElement('div');
    bubble.className = `wa-msg ${sender}`;

    if (imageUrl) {
      const img = document.createElement('img');
      img.src = imageUrl;
      img.alt = 'صورة الطلب';
      img.className = 'wa-msg-image';
      bubble.appendChild(img);
    }

    if (html) {
      const content = document.createElement('div');
      content.innerHTML = html;
      bubble.appendChild(content);
    } else if (text) {
      const content = document.createElement('div');
      content.textContent = text;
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

  function botReply(payload, delay = 520) {
    return new Promise((resolve) => {
      storeSubtitleEl.textContent = 'يكتب الآن...';
      const typingBubble = document.createElement('div');
      typingBubble.className = 'wa-msg bot';
      typingBubble.innerHTML =
        '<div class="wa-typing"><span></span><span></span><span></span></div>';
      chatMessages.appendChild(typingBubble);
      scrollToBottom();

      setTimeout(() => {
        typingBubble.remove();
        storeSubtitleEl.textContent = defaultSubtitle;
        addMessage({ sender: 'bot', ...payload });
        resolve();
      }, delay);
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

  function setInputState({ placeholder, type = 'text', disabled = false }) {
    messageInput.placeholder = placeholder;
    messageInput.type = type;
    messageInput.disabled = disabled;
    sendBtn.disabled = disabled;
    if (!disabled) {
      messageInput.focus();
    }
  }

  function clearPendingImage() {
    if (orderData.imagePreviewUrl) {
      URL.revokeObjectURL(orderData.imagePreviewUrl);
    }
    orderData.imageFile = null;
    orderData.imagePreviewUrl = '';
    imageInput.value = '';
    imagePreviewBar.hidden = true;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function showReviewStep() {
    step = 'confirm';
    setInputState({
      placeholder: 'اضغط على تأكيد وإرسال الطلب بالأسفل...',
      disabled: true,
    });

    const summaryHtml = `
      <div>ممتاز! راجع بيانات طلبك قبل الإرسال:</div>
      <div class="wa-summary-card">
        <div><strong>الاسم:</strong> ${escapeHtml(orderData.name)}</div>
        <div><strong>رقم التليفون:</strong> <span dir="ltr">${escapeHtml(orderData.phone)}</span></div>
        <div><strong>تفاصيل الطلب:</strong> ${escapeHtml(orderData.details)}</div>
        <div><strong>صورة الطلب:</strong> ${orderData.imageFile ? 'تم إرفاق صورة ✅' : 'بدون صورة'}</div>
      </div>
    `;

    await botReply({ html: summaryHtml }, 450);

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
    if (orderData.imageFile) {
      formData.append('image', orderData.imageFile);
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
      await botReply(
        {
          text: `🎉 تم استلام طلبك بنجاح!\nرقم الطلب: #${data.order.id}\n\nسيتواصل معك فريقنا قريباً على واتساب من خلال الرقم الذي أدخلته. شكراً لتواصلك معنا!`,
        },
        600
      );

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

    // If user is on the photo step and has selected an image
    if (step === 'photo' && orderData.imageFile) {
      const caption = messageInput.value.trim();
      if (caption) {
        orderData.details = `${orderData.details}\nملاحظة مع الصورة: ${caption}`;
      }
      messageInput.value = '';
      imagePreviewBar.hidden = true;
      setQuickActions([]);
      addMessage({
        sender: 'user',
        imageUrl: orderData.imagePreviewUrl,
        text: caption || 'صورة الطلب 📷',
      });
      await showReviewStep();
      return;
    }

    const text = messageInput.value.trim();
    if (!text) return;

    messageInput.value = '';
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
      await botReply({
        text: `أهلاً بك يا ${orderData.name} 👋\nمن فضلك اكتب رقم تليفونك (يفضل عليه واتساب) عشان نتواصل معك بسهولة:`,
      });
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
        placeholder: 'اكتب تفاصيل طلبك (المنتج، الكمية، العنوان...) ',
        type: 'text',
      });
      await botReply({
        text: 'تمام جداً 👍\nدلوقتي اكتب تفاصيل طلبك بالكامل (اسم المنتج، اللون أو المقاس، الكمية، أو أي ملاحظات):',
      });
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
        placeholder: 'اضغط على أيقونة الكاميرا لإرفاق صورة أو اختر تخطي...',
        type: 'text',
      });
      await botReply({
        text: 'لو عندك صورة للطلب أو المنتج ابعتها دلوقتي 📷\nولو مفيش صورة اضغط على "تخطي بدون صورة".',
      });
      setQuickActions([
        {
          label: '📷 إرفاق صورة الطلب',
          variant: 'primary',
          onClick: () => imageInput.click(),
        },
        {
          label: '⏭️ تخطي بدون صورة',
          variant: 'secondary',
          onClick: async () => {
            clearPendingImage();
            setQuickActions([]);
            addMessage({ sender: 'user', text: 'تخطي بدون صورة' });
            await showReviewStep();
          },
        },
      ]);
      return;
    }

    if (step === 'photo') {
      // User typed an extra note instead of uploading a photo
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
        const maxDim = 1280;
        let { width, height } = img;
        if (width <= maxDim && height <= maxDim && file.size <= 1.5 * 1024 * 1024) {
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
            resolve(new File([blob], 'order-photo.jpg', { type: 'image/jpeg' }));
          },
          'image/jpeg',
          0.82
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
    const rawFile = imageInput.files && imageInput.files[0];
    if (!rawFile) return;

    if (!rawFile.type.startsWith('image/')) {
      alert('يرجى اختيار ملف صورة فقط (JPG, PNG, WEBP).');
      imageInput.value = '';
      return;
    }

    const file = await compressImageIfNeeded(rawFile);

    if (file.size > 4 * 1024 * 1024) {
      alert('حجم الصورة كبير جداً، الحد الأقصى 4 ميجابايت.');
      imageInput.value = '';
      return;
    }

    if (orderData.imagePreviewUrl) {
      URL.revokeObjectURL(orderData.imagePreviewUrl);
    }

    orderData.imageFile = file;
    orderData.imagePreviewUrl = URL.createObjectURL(file);

    if (step === 'photo') {
      // Immediately send photo in chat & proceed to review for effortless UX
      imagePreviewBar.hidden = true;
      setQuickActions([]);
      addMessage({
        sender: 'user',
        imageUrl: orderData.imagePreviewUrl,
        text: 'صورة الطلب 📷',
      });
      showReviewStep();
    } else {
      // Attached early: show preview bar so it's included with the order
      previewThumb.src = orderData.imagePreviewUrl;
      previewName.textContent = file.name;
      imagePreviewBar.hidden = false;
    }
  }

  async function startConversation() {
    isBusy = false;
    step = 'name';
    orderData.name = '';
    orderData.phone = '';
    orderData.details = '';
    clearPendingImage();
    setQuickActions([]);

    // Remove previous messages except date pill & notice banner
    chatMessages.querySelectorAll('.wa-msg').forEach((el) => el.remove());

    setInputState({
      placeholder: 'اكتب اسمك هنا...',
      type: 'text',
      disabled: false,
    });

    const welcomeText = sourcePost
      ? `أهلاً وسهلاً بك! 👋\nشكراً لتواصلك معنا بخصوص (${sourcePost}).\n\nلتسجيل طلبك بسرعة، من فضلك اكتب اسمك الكريم:`
      : 'أهلاً وسهلاً بك! 👋\nيسعدنا استقبال طلبك والتواصل معك على واتساب.\n\nلتسجيل طلبك في ثواني، من فضلك اكتب اسمك الكريم:';

    await botReply({ text: welcomeText }, 420);
  }

  async function loadConfig() {
    try {
      const res = await fetch('/api/config');
      const data = await res.json();
      if (data.ok) {
        if (data.storeName) {
          storeNameEl.textContent = data.storeName;
          document.title = `${data.storeName} • واتساب`;
        }
        if (data.storeSubtitle) {
          defaultSubtitle = data.storeSubtitle;
          storeSubtitleEl.textContent = defaultSubtitle;
        }
      }
    } catch {
      // Fallback to default texts
    }
  }

  // Event listeners
  sendBtn.addEventListener('click', handleSend);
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
  removePreviewBtn.addEventListener('click', clearPendingImage);
  restartBtn.addEventListener('click', startConversation);

  // Boot
  loadConfig().then(startConversation);
})();
