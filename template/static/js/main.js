(function () {
  'use strict';

  /* ---------- Переключение темы ---------- */

  var root = document.documentElement;
  var THEME_KEY = 'theme';

  function updateThemeButton() {
    var button = document.querySelector('[data-theme-toggle]');
    if (!button) return;
    var isLight = root.dataset.theme === 'light';
    button.setAttribute('aria-label', isLight ? 'Включить тёмную тему' : 'Включить светлую тему');
    button.setAttribute('aria-pressed', String(isLight));
  }

  function setTheme(theme) {
    if (theme === 'light' || theme === 'dark') {
      root.dataset.theme = theme;
    } else {
      delete root.dataset.theme;
    }
    updateThemeButton();
  }

  updateThemeButton();

  document.addEventListener('click', function (event) {
    var button = event.target.closest ? event.target.closest('[data-theme-toggle]') : null;
    if (!button) return;
    var next = root.dataset.theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch (err) {
      /* localStorage может быть недоступен — тема просто не запомнится */
    }
  });

  /* ---------- Мобильное меню ---------- */

  var layout = document.querySelector('.layout');
  var menuToggle = document.querySelector('.menu_toggle');
  if (layout && menuToggle) {
    var nav = document.getElementById('site-nav') || layout.querySelector('.nav-card');

    var setMenuOpen = function (open) {
      layout.classList.toggle('nav-open', open);
      menuToggle.setAttribute('aria-expanded', String(open));
      menuToggle.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
    };

    menuToggle.addEventListener('click', function () {
      setMenuOpen(!layout.classList.contains('nav-open'));
    });

    if (nav) {
      nav.addEventListener('click', function (event) {
        var link = event.target && event.target.closest ? event.target.closest('a') : null;
        if (link) setMenuOpen(false);
      });
    }

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && layout.classList.contains('nav-open')) {
        setMenuOpen(false);
        menuToggle.focus();
      }
    });

    if (window.matchMedia) {
      var mobileQuery = window.matchMedia('(max-width: 760px)');
      var handleViewport = function (event) {
        if (!event.matches) setMenuOpen(false);
      };
      if (mobileQuery.addEventListener) {
        mobileQuery.addEventListener('change', handleViewport);
      } else if (mobileQuery.addListener) {
        mobileQuery.addListener(handleViewport);
      }
    }
  }

  /* ---------- Робот-ассистент ---------- */

  var DEFAULT_PHRASES = [
    'Здравствуйте! Я помогу сориентироваться на сайте.',
    'Загляните в раздел «Информация» — там собраны основные сведения.',
    'На странице «Конструкция» модель можно рассмотреть со всех сторон.',
    'На странице «Принцип работы» показано, как нейромодулятор считывает биосигналы.',
    'Инструкция по обслуживанию находится в разделе «Обслуживание».'
  ];

  var mascot = document.querySelector('.mascot');
  if (mascot) {
    var bubble = mascot.querySelector('.mascot__bubble');
    var phrases = [];
    try {
      phrases = JSON.parse(mascot.getAttribute('data-phrases') || '[]');
    } catch (err) {
      phrases = [];
    }
    if (!Array.isArray(phrases)) phrases = [];
    phrases = phrases.filter(function (phrase) {
      return typeof phrase === 'string' && phrase.trim() !== '';
    });
    if (phrases.length === 0) phrases = DEFAULT_PHRASES;

    var lastPhraseIndex = -1;
    var hideTimer = null;

    var showPhrase = function () {
      if (!bubble) return;
      var index = Math.floor(Math.random() * phrases.length);
      if (phrases.length > 1 && index === lastPhraseIndex) {
        index = (index + 1) % phrases.length;
      }
      lastPhraseIndex = index;
      bubble.textContent = phrases[index];
      bubble.hidden = false;
      clearTimeout(hideTimer);
      hideTimer = setTimeout(function () {
        bubble.hidden = true;
      }, 5000);
    };

    mascot.addEventListener('click', showPhrase);
    mascot.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        showPhrase();
      }
    });
  }

  /* ---------- Видео на странице «Имплантация» ---------- */

  var videoWraps = document.querySelectorAll('.video_wrap');
  Array.prototype.forEach.call(videoWraps, function (wrap) {
    var video = wrap.querySelector('video');
    var playButton = wrap.querySelector('.video_play');
    var errorBox = wrap.querySelector('.video_error');
    if (!video || !playButton) return;

    var showError = function () {
      if (errorBox) errorBox.hidden = false;
      wrap.classList.add('is-playing');
    };

    playButton.addEventListener('click', function () {
      video.controls = true;
      wrap.classList.add('is-playing');
      var promise = video.play();
      if (promise && typeof promise.catch === 'function') {
        promise.catch(function () {
          video.controls = false;
          wrap.classList.remove('is-playing');
        });
      }
    });

    video.addEventListener('ended', function () {
      video.controls = false;
      wrap.classList.remove('is-playing');
    });

    video.addEventListener('error', showError);
    var source = video.querySelector('source');
    if (source) source.addEventListener('error', showError);
  });
})();
