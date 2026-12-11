(function () {
  'use strict';

  var alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  var wordSize = 0x100000000;

  function decodeSecret(text) {
    var match = /^([A-Za-z2-7]+)(=*)$/.exec(text.replace(/[\s-]/g, ''));
    if (!match) throw new Error('请输入有效的 Base32 密钥');

    var symbols = match[1].toUpperCase();
    var bytes = new Uint8Array(Math.floor(symbols.length * 5 / 8));
    var bits = 0, buffer = 0, offset = 0;
    for (var i = 0; i < symbols.length; i++) {
      buffer = (buffer << 5) | alphabet.indexOf(symbols[i]);
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        bytes[offset++] = buffer >>> bits;
        buffer &= (1 << bits) - 1;
      }
    }
    var expectedPadding = (8 - symbols.length % 8) % 8;
    if (!bytes.length || bits > 4 || buffer !== 0 || (match[2] && match[2].length !== expectedPadding)) {
      throw new Error('请输入有效的 Base32 密钥');
    }

    return CryptoJS.lib.WordArray.create(bytes);
  }

  function readSettings(text) {
    var secret = text.trim(), algorithm = 'SHA1', digits = 6, period = 30;
    if (/^otpauth:/i.test(secret)) {
      var url;
      try { url = new URL(secret); } catch (e) { /* handled below */ }
      if (!url || url.protocol !== 'otpauth:' || url.hostname.toLowerCase() !== 'totp') {
        throw new Error('请输入 otpauth://totp/ 开头的设置链接');
      }
      secret = url.searchParams.get('secret') || '';
      algorithm = (url.searchParams.get('algorithm') || 'SHA1').toUpperCase();
      digits = Number(url.searchParams.get('digits') || '6');
      period = Number(url.searchParams.get('period') || '30');
    }
    if (!['SHA1', 'SHA256', 'SHA512'].includes(algorithm) ||
        ![6, 8].includes(digits) || !Number.isSafeInteger(period * 1000) ||
        !Number.isInteger(period) || period <= 0) {
      throw new Error('设置链接的算法、位数或周期无效');
    }
    return { key: decodeSecret(secret), hmac: CryptoJS['Hmac' + algorithm], digits: digits, periodMs: period * 1000 };
  }

  function byteAt(digest, index) {
    return (digest.words[index >>> 2] >>> (24 - (index % 4) * 8)) & 255;
  }

  function generate(settings, counter) {
    var message = CryptoJS.lib.WordArray.create([Math.floor(counter / wordSize), counter >>> 0], 8);
    var digest = settings.hmac(message, settings.key);
    var offset = byteAt(digest, digest.sigBytes - 1) & 15;
    var value = ((byteAt(digest, offset) & 127) << 24) |
      (byteAt(digest, offset + 1) << 16) | (byteAt(digest, offset + 2) << 8) |
      byteAt(digest, offset + 3);
    return String(value % Math.pow(10, settings.digits)).padStart(settings.digits, '0');
  }

  App.register({
    id: 'totp', group: 'dev', icon: '2F', title: '2FA 谷歌验证码',
    desc: '从密钥生成动态验证码，显示刷新倒计时',
    kw: '2fa totp otp google authenticator gg yzm 二次验证 动态验证码',
    scripts: ['vendor/crypto-js.min.js'],
    render: function (el) {
      el.innerHTML =
        '<form class="pane" autocomplete="off">' +
        '<div class="pane-body"><div class="field">' +
        '<label for="totp-secret">Base32 密钥或 otpauth:// 设置链接</label>' +
        '<input id="totp-secret" type="password" maxlength="4096" autocomplete="off" spellcheck="false">' +
        '</div><div class="inline"><button class="btn primary" type="submit">生成验证码</button>' +
        '<button class="btn" id="totp-clear" type="button">清空</button>' +
        '<span class="msg">密钥仅用于当前页面的计算。</span></div>' +
        '<p class="msg err" id="totp-error" role="alert" hidden></p></div></form>' +
        '<div class="pane"><div class="pane-body"><div class="stats">' +
        '<div class="stat"><b id="totp-code" aria-live="polite">—</b><span>当前验证码</span></div>' +
        '<div class="stat"><b id="totp-remaining">—</b><span>剩余时间</span></div></div>' +
        '<div class="inline" style="margin-top:12px">' +
        '<button class="btn" id="totp-copy" type="button" disabled>复制验证码</button></div></div></div>';

      var form = App.$('form', el), input = App.$('#totp-secret', el);
      var code = App.$('#totp-code', el), remaining = App.$('#totp-remaining', el);
      var error = App.$('#totp-error', el), copy = App.$('#totp-copy', el);
      var settings, timer, lastCounter;

      function reset() {
        clearInterval(timer);
        settings = null;
        lastCounter = null;
        code.textContent = remaining.textContent = '—';
        error.textContent = '';
        error.hidden = true;
        input.removeAttribute('aria-invalid');
        copy.disabled = true;
      }

      function tick() {
        var now = Date.now();
        var counter = Math.floor(now / settings.periodMs);
        if (counter !== lastCounter) {
          code.textContent = generate(settings, counter);
          lastCounter = counter;
        }
        remaining.textContent = Math.ceil((settings.periodMs - now % settings.periodMs) / 1000) + ' 秒';
      }

      form.addEventListener('submit', function (event) {
        event.preventDefault();
        reset();
        try {
          settings = readSettings(input.value);
        } catch (e) {
          error.textContent = e.message;
          error.hidden = false;
          input.setAttribute('aria-invalid', 'true');
          input.focus();
          return;
        }
        tick();
        copy.disabled = false;
        timer = setInterval(tick, 250);
      });
      input.addEventListener('input', reset);
      copy.addEventListener('click', function () {
        if (!settings) return;
        tick();
        App.copy(code.textContent);
      });
      App.$('#totp-clear', el).addEventListener('click', function () {
        input.value = '';
        reset();
        input.focus();
      });
      App.onLeave(function () {
        input.value = '';
        reset();
      });
    }
  });
})();
