#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const TEMPLATE_DIR = path.join(ROOT, 'template');
const PAGES_DIR = path.join(TEMPLATE_DIR, 'pages');
const STATIC_DIR = path.join(TEMPLATE_DIR, 'static');
const SITES_DIR = path.join(ROOT, 'sites');
const OUT_DIR = path.join(ROOT, 'docs');

const PAGE_FILES = ['index.html', 'info.html', 'constr.html', 'princip.html', 'implantation.html', 'expluat.html'];
const RESERVED_PATHS = ['ui', 'js', 'vendor'];
const RESERVED_FILES = ['style.css', 'site.json'];

/* ---------- Вспомогательные функции ---------- */

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
}

function formatText(value) {
  return escapeHtml(value).replace(/&lt;(\/?)(em|br)\s*\/?&gt;/gi, (match, closing, tag) => {
    const name = tag.toLowerCase();
    if (name === 'br') return '<br>';
    return closing ? '</em>' : '<em>';
  });
}

function stripTags(value) {
  return String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
}

/* ---------- Валидация копии сайта ---------- */

function validateSite(slug, siteDir) {
  const errors = [];
  const assets = new Set();
  const configPath = path.join(siteDir, 'site.json');

  if (!fs.existsSync(configPath)) {
    return { errors: [`sites/${slug}/site.json: файл не найден`] };
  }

  let config;
  try {
    config = readJson(configPath);
  } catch (error) {
    return { errors: [`sites/${slug}/site.json: некорректный JSON — ${error.message}`] };
  }

  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return { errors: [`sites/${slug}/site.json: ожидается JSON-объект`] };
  }

  const fail = (message) => errors.push(`sites/${slug}/site.json: ${message}`);

  const requireString = (object, key, label) => {
    const value = object && object[key];
    if (typeof value !== 'string' || !value.trim()) {
      fail(`${label}.${key}: ожидается непустая строка`);
      return '';
    }
    return value;
  };

  const optionalString = (object, key) => (
    object && typeof object[key] === 'string' ? object[key] : ''
  );

  const resolveAsset = (reference, label) => {
    if (typeof reference !== 'string' || !reference.trim()) {
      fail(`${label}: не указан путь к файлу`);
      return null;
    }
    const clean = reference.trim().replace(/\\/g, '/');
    if (/^[a-z][a-z0-9+.-]*:/i.test(clean) || clean.startsWith('/') || clean.includes('..') || clean.includes('?') || clean.includes('#')) {
      fail(`${label}: нужен относительный путь внутри sites/${slug}/ без "..", "?", "#" и протокола — ${reference}`);
      return null;
    }
    const normalized = path.posix.normalize(clean);
    const firstSegment = normalized.split('/')[0];
    if (RESERVED_PATHS.includes(firstSegment) || RESERVED_FILES.includes(normalized)) {
      fail(`${label}: путь "${normalized}" зарезервирован шаблоном`);
      return null;
    }
    const absolute = path.resolve(siteDir, normalized);
    const siteRoot = path.resolve(siteDir) + path.sep;
    if (!absolute.startsWith(siteRoot)) {
      fail(`${label}: путь выходит за пределы sites/${slug}/ — ${reference}`);
      return null;
    }
    if (!fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) {
      fail(`${label}: файл не найден — sites/${slug}/${normalized}`);
      return null;
    }
    assets.add(normalized);
    return normalized;
  };

  const parseHome = () => {
    const home = config.home;
    if (!home || typeof home !== 'object' || Array.isArray(home)) {
      fail('home: секция не найдена');
      return { title: '', text: '', heroDesktop: '', heroMobile: '', heroAlt: '' };
    }
    const hero = home.hero;
    let heroDesktop = '';
    let heroMobile = '';
    let heroAlt = '';
    if (!hero || typeof hero !== 'object' || Array.isArray(hero)) {
      fail('home.hero: не найдены параметры главной картинки');
    } else {
      heroDesktop = resolveAsset(hero.desktop, 'home.hero.desktop') || '';
      if (hero.mobile !== undefined && hero.mobile !== null && hero.mobile !== '') {
        heroMobile = resolveAsset(hero.mobile, 'home.hero.mobile') || '';
      }
      heroAlt = optionalString(hero, 'alt');
    }
    return {
      title: requireString(home, 'title', 'home'),
      text: requireString(home, 'text', 'home'),
      heroDesktop,
      heroMobile: heroMobile || heroDesktop,
      heroAlt
    };
  };

  const parseCardsPage = (key) => {
    const section = config[key];
    if (!section || typeof section !== 'object' || Array.isArray(section)) {
      fail(`${key}: секция не найдена`);
      return { title: '', itemsHtml: '' };
    }
    const title = requireString(section, 'title', key);
    if (!Array.isArray(section.items) || section.items.length === 0) {
      fail(`${key}.items: нужен непустой массив карточек`);
      return { title, itemsHtml: '' };
    }
    const cards = section.items.map((item, index) => {
      const label = `${key}.items[${index}]`;
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        fail(`${label}: ожидается объект карточки`);
        return '';
      }
      const image = resolveAsset(item.image, `${label}.image`) || '';
      const itemTitle = requireString(item, 'title', label);
      const itemText = requireString(item, 'text', label);
      const alt = optionalString(item, 'alt') || stripTags(itemTitle);
      return [
        '      <li class="list_item">',
        `        <img class="item_img" src="${escapeHtml(image)}" alt="${escapeHtml(alt)}">`,
        '        <div class="item_info">',
        `          <h2 class="item_head">${formatText(itemTitle)}</h2>`,
        `          <p class="item_text">${formatText(itemText)}</p>`,
        '        </div>',
        '      </li>'
      ].join('\n');
    }).filter(Boolean);
    return { title, itemsHtml: cards.join('\n') };
  };

  const parsePrincip = () => {
    const section = config.princip;
    if (!section || typeof section !== 'object' || Array.isArray(section)) {
      fail('princip: секция не найдена');
      return { title: '', textHtml: '', mediaHtml: '', mediaClass: '' };
    }
    const title = requireString(section, 'title', 'princip');
    const text = requireString(section, 'text', 'princip');
    const textHtml = text
      .split(/\r?\n\s*\r?\n/)
      .map((paragraph) => paragraph.trim())
      .filter(Boolean)
      .map((paragraph) => `      <p>${formatText(paragraph)}</p>`)
      .join('\n');

    let mediaHtml = '';
    let mediaClass = '';
    const mediaRef = typeof section.media === 'string' ? section.media.trim() : '';
    if (mediaRef) {
      const media = resolveAsset(section.media, 'princip.media');
      if (media) {
        const ext = path.posix.extname(media).toLowerCase();
        if (ext === '.mp4' || ext === '.webm') {
          const mime = ext === '.webm' ? 'video/webm' : 'video/mp4';
          mediaHtml = `      <video class="princip_media_el" autoplay loop muted playsinline controls><source src="${escapeHtml(media)}" type="${mime}"></video>`;
          mediaClass = ' princip_media--custom';
        } else if (['.gif', '.png', '.jpg', '.jpeg', '.webp', '.avif', '.svg'].includes(ext)) {
          const alt = optionalString(section, 'alt') || stripTags(title);
          mediaHtml = `      <img class="princip_media_el" src="${escapeHtml(media)}" alt="${escapeHtml(alt)}">`;
          mediaClass = ' princip_media--custom';
        } else {
          fail(`princip.media: поддерживаются только .mp4, .webm, .gif, .png, .jpg, .jpeg, .webp, .avif и .svg — ${media}`);
        }
      }
    }

    return { title, textHtml, mediaHtml, mediaClass };
  };

  const parseConstr = () => {
    const section = config.constr;
    if (!section || typeof section !== 'object' || Array.isArray(section)) {
      fail('constr: секция не найдена');
      return { title: '', model: '' };
    }
    const title = requireString(section, 'title', 'constr');
    const model = resolveAsset(section.model, 'constr.model') || '';
    if (model && !/\.glb$/i.test(model)) {
      fail(`constr.model: ожидается файл формата .glb — ${model}`);
    }
    return { title, model };
  };

  const parseImplantation = () => {
    const section = config.implantation;
    if (!section || typeof section !== 'object' || Array.isArray(section)) {
      fail('implantation: секция не найдена');
      return { title: '', video: '' };
    }
    const title = requireString(section, 'title', 'implantation');
    const video = resolveAsset(section.video, 'implantation.video') || '';
    if (video && !/\.mp4$/i.test(video)) {
      fail(`implantation.video: ожидается файл формата .mp4 — ${video}`);
    }
    return { title, video };
  };

  const parseAssistant = () => {
    if (config.assistant === undefined) return [];
    if (!config.assistant || typeof config.assistant !== 'object' || Array.isArray(config.assistant)) {
      fail('assistant: ожидается объект');
      return [];
    }
    if (!Array.isArray(config.assistant.phrases)) {
      fail('assistant.phrases: ожидается массив строк');
      return [];
    }
    const phrases = [];
    config.assistant.phrases.forEach((phrase, index) => {
      if (typeof phrase !== 'string' || !phrase.trim()) {
        fail(`assistant.phrases[${index}]: ожидается непустая строка`);
      } else {
        phrases.push(phrase.trim());
      }
    });
    return phrases;
  };

  const pages = {
    home: parseHome(),
    info: parseCardsPage('info'),
    constr: parseConstr(),
    princip: parsePrincip(),
    implantation: parseImplantation(),
    expluat: parseCardsPage('expluat')
  };
  const phrases = parseAssistant();

  return { slug, dir: siteDir, config, pages, phrases, assets, errors };
}

/* ---------- Рендер страниц ---------- */

function renderTemplate(template, variables, templateName) {
  return template.replace(/\{\{([A-Z0-9_]+)\}\}/g, (match, key) => {
    if (!Object.prototype.hasOwnProperty.call(variables, key)) {
      throw new Error(`В шаблоне ${templateName} найден неизвестный placeholder ${match}`);
    }
    return variables[key];
  });
}

function buildCommonVariables(site, title) {
  const plainTitle = stripTags(title);
  return {
    PAGE_TITLE: escapeHtml(plainTitle),
    PAGE_TITLE_ATTR: escapeHtml(plainTitle),
    PAGE_HEADING: formatText(title),
    ASSISTANT_PHRASES_ATTR: escapeHtml(JSON.stringify(site.phrases))
  };
}

function renderSitePages(site, templates) {
  const { pages } = site;
  const result = {};

  result['index.html'] = renderTemplate(templates['index.html'], {
    ...buildCommonVariables(site, pages.home.title),
    HOME_HERO_DESKTOP: escapeHtml(pages.home.heroDesktop),
    HOME_HERO_MOBILE: escapeHtml(pages.home.heroMobile),
    HOME_HERO_ALT: escapeHtml(pages.home.heroAlt),
    HOME_TITLE: formatText(pages.home.title),
    HOME_TEXT: formatText(pages.home.text)
  }, 'index.html');

  result['info.html'] = renderTemplate(templates['info.html'], {
    ...buildCommonVariables(site, pages.info.title),
    INFO_ITEMS: pages.info.itemsHtml
  }, 'info.html');

  result['constr.html'] = renderTemplate(templates['constr.html'], {
    ...buildCommonVariables(site, pages.constr.title),
    MODEL_SRC: escapeHtml(pages.constr.model)
  }, 'constr.html');

  result['princip.html'] = renderTemplate(templates['princip.html'], {
    ...buildCommonVariables(site, pages.princip.title),
    PRINCIP_MEDIA: pages.princip.mediaHtml,
    PRINCIP_MEDIA_CLASS: pages.princip.mediaClass,
    PRINCIP_TEXT: pages.princip.textHtml
  }, 'princip.html');

  result['implantation.html'] = renderTemplate(templates['implantation.html'], {
    ...buildCommonVariables(site, pages.implantation.title),
    VIDEO_SRC: escapeHtml(pages.implantation.video)
  }, 'implantation.html');

  result['expluat.html'] = renderTemplate(templates['expluat.html'], {
    ...buildCommonVariables(site, pages.expluat.title),
    EXPLUAT_ITEMS: pages.expluat.itemsHtml
  }, 'expluat.html');

  return result;
}

function renderRootIndex(sites) {
  const links = sites.map((site) => {
    const title = stripTags(site.pages.home.title) || site.slug;
    return `      <li><a href="${escapeHtml(site.slug)}/index.html"><span class="name">${escapeHtml(title)}</span><span class="path">/${escapeHtml(site.slug)}/</span></a></li>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Копии сайта</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      padding: 40px 20px;
      font-family: 'Segoe UI', Arial, sans-serif;
      background: #0a1f3d;
      color: #ffffff;
    }
    main { max-width: 760px; margin: 0 auto; }
    h1 { margin: 0 0 24px; font-size: 30px; line-height: 1.25; }
    ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
    a {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      padding: 18px 20px;
      border: 2px solid #35b6d9;
      border-radius: 8px;
      color: #ffffff;
      text-decoration: none;
      background: rgba(14, 42, 82, 0.5);
      transition: background 0.2s;
    }
    a:hover { background: linear-gradient(90deg, #0d3a6e 0%, #17a4b8 100%); }
    .path { color: #37c8e8; white-space: nowrap; }
    a:hover .path { color: #ffffff; }
    @media (max-width: 600px) {
      a { flex-direction: column; gap: 6px; }
    }
  </style>
</head>
<body>
  <main>
    <h1>Копии сайта</h1>
    <ul>
${links}
    </ul>
  </main>
</body>
</html>
`;
}

/* ---------- Сборка ---------- */

function main() {
  if (!fs.existsSync(PAGES_DIR) || !fs.existsSync(STATIC_DIR)) {
    console.error('Не найдена папка template/. Запустите скрипт из корня репозитория.');
    process.exit(1);
  }

  const templates = {};
  for (const file of PAGE_FILES) {
    const filePath = path.join(PAGES_DIR, file);
    if (!fs.existsSync(filePath)) {
      console.error(`Не найден шаблон template/pages/${file}`);
      process.exit(1);
    }
    templates[file] = fs.readFileSync(filePath, 'utf8');
  }

  if (!fs.existsSync(SITES_DIR)) {
    console.error('Не найдена папка sites/ с копиями сайта.');
    process.exit(1);
  }

  const sites = [];
  const allErrors = [];

  const entries = fs.readdirSync(SITES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const slug = entry.name;
    if (!/^[a-z0-9][a-z0-9_-]*$/i.test(slug)) {
      allErrors.push(`sites/${slug}: имя папки должно содержать только латиницу, цифры, "-" и "_"`);
      continue;
    }
    const site = validateSite(slug, path.join(SITES_DIR, slug));
    if (site.errors && site.errors.length) {
      allErrors.push(...site.errors);
    } else {
      sites.push(site);
    }
  }

  if (entries.length === 0) {
    allErrors.push('sites/: нет ни одной копии сайта. Добавьте папку с site.json.');
  }

  if (allErrors.length) {
    console.error('\nСборка остановлена. Найдены ошибки:\n');
    allErrors.forEach((message) => console.error(`  - ${message}`));
    console.error(`\nВсего ошибок: ${allErrors.length}\n`);
    process.exit(1);
  }

  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, '.nojekyll'), '');

  for (const site of sites) {
    const outDir = path.join(OUT_DIR, site.slug);
    fs.mkdirSync(outDir, { recursive: true });

    fs.cpSync(STATIC_DIR, outDir, { recursive: true });

    for (const asset of site.assets) {
      const target = path.join(outDir, asset);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(site.dir, asset), target);
    }

    const rendered = renderSitePages(site, templates);
    for (const file of PAGE_FILES) {
      fs.writeFileSync(path.join(outDir, file), rendered[file]);
    }

    console.log(`✓ ${site.slug} → docs/${site.slug}/ (${PAGE_FILES.length} страниц, ${site.assets.size} файлов контента)`);
  }

  fs.writeFileSync(path.join(OUT_DIR, 'index.html'), renderRootIndex(sites));
  console.log(`\nГотово. Список копий: docs/index.html. Локальный просмотр: node serve.js`);
}

main();
