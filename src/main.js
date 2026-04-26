(function () {
  'use strict';

  const STORAGE_KEY = 'room-planner-fixed-projects-v1';
  const ACTIVE_KEY = 'room-planner-fixed-active-v1';
  const PAD = 80;
  const app = document.getElementById('app');

  const standardLibrary = [
    item('std-table', 'Стол', 'table', 120, 60, 75, '#2563eb', '▭', false, true, 'Стандартный стол 120×60 см'),
    item('std-chair', 'Стул', 'chair', 45, 45, 90, '#16a34a', '◻', false, true, 'Стул 45×45 см'),
    item('std-wardrobe', 'Шкаф', 'wardrobe', 100, 60, 220, '#7c3aed', '▥', false, true, 'Шкаф 100×60 см'),
    item('std-sofa', 'Диван', 'sofa', 200, 90, 90, '#db2777', '▰', false, true, 'Диван 200×90 см'),
    item('std-mirror', 'Зеркало', 'mirror', 80, 5, 180, '#06b6d4', '◫', true, false, 'Зеркало 80×5 см'),
    item('std-radiator', 'Радиатор', 'radiator', 100, 10, 60, '#f97316', '▤', true, false, 'Радиатор 100×10 см'),
    item('std-cabinet', 'Тумба', 'cabinet', 80, 40, 65, '#ca8a04', '▣', false, true, 'Тумба 80×40 см'),
    item('std-armchair', 'Кресло', 'armchair', 80, 80, 95, '#0891b2', '◼', false, true, 'Кресло 80×80 см')
  ];

  let projects = loadProjects();
  let activeId = loadActiveId(projects);
  let selected = { kind: 'room', id: activeProject().room.id };
  let history = [];
  let future = [];
  let clipboard = null;
  let drag = null;
  let toastTimer = null;
  let leftOpen = true;
  let rightOpen = true;

  render();
  showToast('Готово. Данные сохраняются автоматически.');

  function item(id, name, type, widthCm, depthCm, heightCm, color, icon, canMountOnWall, canPlaceOnFloor, notes) {
    return { id, name, type, widthCm, depthCm, heightCm, color, icon, canMountOnWall, canPlaceOnFloor, notes };
  }

  function uid(prefix) {
    return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`;
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(Number(value) || 0, min), max);
  }

  function roundTo(value, step) {
    if (!step) return value;
    return Math.round(value / step) * step;
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
  }

  function areaText(cm2) {
    return `${(cm2 / 10000).toFixed(2)} м²`;
  }

  function createRoom(name) {
    return {
      id: uid('room'),
      name,
      widthCm: 520,
      heightCm: 340,
      wallThicknessCm: 12,
      gridSizeCm: 10,
      scale: 1,
      settings: { showGrid: true, showLabels: true, snapToGrid: true, snapToWalls: true, snapToObjects: false, zoom: 1, panX: 0, panY: 0 }
    };
  }

  function createProject(name = 'Мой план помещения') {
    const now = new Date().toISOString();
    return {
      id: uid('project'),
      name,
      room: createRoom(name),
      objects: [],
      wallElements: [
        { id: uid('wall'), type: 'window', name: 'Окно 1', wall: 'top', offsetCm: 80, widthCm: 120, depthCm: 12, heightCm: 140, direction: 'right', color: '#38bdf8', rotation: 0 },
        { id: uid('wall'), type: 'door', name: 'Дверь', wall: 'right', offsetCm: 120, widthCm: 80, depthCm: 12, heightCm: 210, direction: 'right', color: '#f59e0b', rotation: 0 }
      ],
      customLibrary: [],
      createdAt: now,
      updatedAt: now
    };
  }

  function normalizeProject(project) {
    const fallback = createProject(project?.name || 'Импортированный проект');
    return {
      ...fallback,
      ...(project || {}),
      id: project?.id || uid('project'),
      name: project?.name || fallback.name,
      room: { ...fallback.room, ...(project?.room || {}), settings: { ...fallback.room.settings, ...(project?.room?.settings || {}) } },
      objects: Array.isArray(project?.objects) ? project.objects : [],
      wallElements: Array.isArray(project?.wallElements) ? project.wallElements : [],
      customLibrary: Array.isArray(project?.customLibrary) ? project.customLibrary : [],
      updatedAt: new Date().toISOString()
    };
  }

  function loadProjects() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [createProject()];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length ? parsed.map(normalizeProject) : [createProject()];
    } catch {
      return [createProject()];
    }
  }

  function loadActiveId(list) {
    try {
      const saved = localStorage.getItem(ACTIVE_KEY);
      return list.some((project) => project.id === saved) ? saved : list[0].id;
    } catch {
      return list[0].id;
    }
  }

  function persist() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
    localStorage.setItem(ACTIVE_KEY, activeId);
  }

  function activeProject() {
    return projects.find((project) => project.id === activeId) || projects[0];
  }

  function setActiveProject(next, withHistory = true) {
    const current = activeProject();
    if (withHistory) {
      history.push(structuredClone(current));
      history = history.slice(-50);
      future = [];
    }
    next.updatedAt = new Date().toISOString();
    projects = projects.map((project) => (project.id === current.id ? next : project));
    persist();
    render();
  }

  function patchProject(mutator, withHistory = true) {
    const next = structuredClone(activeProject());
    mutator(next);
    setActiveProject(next, withHistory);
  }

  function render() {
    const project = activeProject();
    const analysis = analyze(project);
    app.innerHTML = `
      <div class="app">
        ${renderTopbar(project)}
        <main class="workspace">
          ${renderLibrary(project)}
          ${renderCanvas(project, analysis)}
          ${renderProperties(project, analysis)}
        </main>
      </div>
    `;
    bindEvents();
  }

  function renderTopbar(project) {
    return `
      <header class="topbar">
        <div class="brand">
          <div class="brand-kicker">Room Planner</div>
          <input class="project-name" id="projectName" value="${escapeHtml(project.name)}" />
        </div>
        <select class="select" id="projectSelect" style="max-width:240px">
          ${projects.map((p) => `<option value="${p.id}" ${p.id === project.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
        </select>
        <button class="btn" data-action="new-project">Новый</button>
        <button class="btn danger" data-action="delete-project">Удалить проект</button>
        <button class="btn" data-action="undo" ${history.length ? '' : 'disabled'}>Undo</button>
        <button class="btn" data-action="redo" ${future.length ? '' : 'disabled'}>Redo</button>
        <button class="btn" data-action="import-json">Импорт JSON</button>
        <button class="btn" data-action="export-json">Экспорт JSON</button>
        <button class="btn" data-action="export-png">PNG</button>
        <button class="btn" data-action="zoom-out">−</button>
        <button class="btn" data-action="zoom-in">+</button>
        <button class="btn" data-action="fit-plan">Весь план</button>
        <button class="btn" data-action="toggle-grid">Сетка: ${project.room.settings.showGrid ? 'вкл' : 'выкл'}</button>
        <button class="btn" data-action="toggle-left">Библиотека</button>
        <button class="btn" data-action="toggle-right">Свойства</button>
        <input id="jsonInput" type="file" accept="application/json" class="hidden" />
      </header>
    `;
  }

  function renderLibrary(project) {
    const library = [...standardLibrary, ...project.customLibrary];
    return `
      <aside class="sidebar ${leftOpen ? '' : 'closed'}" id="leftPanel">
        <div>
          <h2 class="panel-title">Библиотека</h2>
          <p class="panel-subtitle">Добавляй стандартные и свои предметы. Все размеры — в сантиметрах.</p>
        </div>
        <input class="input" id="librarySearch" placeholder="Поиск предметов" />
        <select class="select" id="libraryType">
          <option value="all">Все типы</option>
          <option value="table">Столы</option><option value="chair">Стулья</option><option value="wardrobe">Шкафы</option><option value="sofa">Диваны</option><option value="mirror">Зеркала</option><option value="equipment">Оборудование</option><option value="custom">Произвольные</option>
        </select>
        <div class="row wrap">
          <button class="btn primary" data-action="open-item-modal">Создать предмет</button>
          <button class="btn" data-action="open-wall-modal">Арх. элемент</button>
        </div>
        <div class="scroll" id="libraryList">
          ${library.map(renderLibraryItem).join('')}
        </div>
      </aside>
    `;
  }

  function renderLibraryItem(item) {
    return `
      <div class="card object-card" data-lib-card="${item.id}" data-type="${item.type}" data-name="${escapeHtml(item.name.toLowerCase())}">
        <div class="object-head">
          <div>
            <div class="object-name">${escapeHtml(item.icon)} ${escapeHtml(item.name)}</div>
            <div class="object-size">${item.widthCm}×${item.depthCm}×${item.heightCm} см</div>
          </div>
          <span class="color-dot" style="background:${item.color}"></span>
        </div>
        <p class="small muted">${escapeHtml(item.notes || 'Без комментария')}</p>
        <button class="btn dark" style="width:100%" data-action="add-lib" data-id="${item.id}">Добавить на план</button>
      </div>
    `;
  }

  function renderCanvas(project, analysis) {
    return `
      <section class="canvas-wrap">
        <div class="canvas-card">
          <svg id="plannerSvg" viewBox="${viewBox(project.room)}" xmlns="http://www.w3.org/2000/svg">
            <defs><filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="3" flood-opacity="0.18" /></filter></defs>
            ${renderSvg(project, analysis)}
          </svg>
        </div>
        <div class="tips">
          <b>Управление:</b>
          <span>drag объекта — перемещение</span>
          <span>drag по пустому полю — панорамирование</span>
          <span>Delete — удалить</span>
          <span>R — поворот 90°</span>
          <span>Ctrl+C / Ctrl+V — копировать / вставить</span>
        </div>
      </section>
    `;
  }

  function viewBox(room) {
    const zoom = clamp(room.settings.zoom, 0.35, 4);
    return `${-PAD + room.settings.panX} ${-PAD + room.settings.panY} ${(room.widthCm + PAD * 2) / zoom} ${(room.heightCm + PAD * 2) / zoom}`;
  }

  function renderSvg(project, analysis) {
    const { room } = project;
    const grid = [];
    if (room.settings.showGrid) {
      for (let x = 0; x <= room.widthCm; x += room.gridSizeCm) grid.push(`<line class="grid-line" x1="${x}" y1="0" x2="${x}" y2="${room.heightCm}" />`);
      for (let y = 0; y <= room.heightCm; y += room.gridSizeCm) grid.push(`<line class="grid-line" x1="0" y1="${y}" x2="${room.widthCm}" y2="${y}" />`);
    }
    const labels = room.settings.showLabels ? `
      <g class="label">
        <line x1="0" y1="-32" x2="${room.widthCm}" y2="-32" stroke="#64748b" />
        <line x1="0" y1="-39" x2="0" y2="-25" stroke="#64748b" />
        <line x1="${room.widthCm}" y1="-39" x2="${room.widthCm}" y2="-25" stroke="#64748b" />
        <text x="${room.widthCm / 2}" y="-42" text-anchor="middle">${room.widthCm} см</text>
        <line x1="-32" y1="0" x2="-32" y2="${room.heightCm}" stroke="#64748b" />
        <line x1="-39" y1="0" x2="-25" y2="0" stroke="#64748b" />
        <line x1="-39" y1="${room.heightCm}" x2="-25" y2="${room.heightCm}" stroke="#64748b" />
        <text x="-42" y="${room.heightCm / 2}" text-anchor="middle" transform="rotate(-90 -42 ${room.heightCm / 2})">${room.heightCm} см</text>
        <line x1="0" y1="${room.heightCm + 34}" x2="100" y2="${room.heightCm + 34}" stroke="#2563eb" stroke-width="3" />
        <text x="50" y="${room.heightCm + 56}" text-anchor="middle">100 см</text>
      </g>
    ` : '';
    return `
      <rect class="svg-bg" x="${-PAD * 5}" y="${-PAD * 5}" width="${room.widthCm + PAD * 10}" height="${room.heightCm + PAD * 10}" data-empty="1" />
      ${grid.join('')}
      <rect class="room-fill" x="0" y="0" width="${room.widthCm}" height="${room.heightCm}" data-empty="1" />
      <rect class="wall" x="0" y="0" width="${room.widthCm}" height="${room.heightCm}" style="stroke-width:${Math.max(4, room.wallThicknessCm)}" data-empty="1" />
      ${labels}
      ${project.wallElements.map((el) => renderWallElement(el, room)).join('')}
      ${project.objects.slice().sort((a, b) => (a.layer || 0) - (b.layer || 0)).map((obj) => renderObject(obj, room, analysis)).join('')}
    `;
  }

  function renderWallElement(el, room) {
    const selectedClass = selected?.kind === 'wallElement' && selected.id === el.id;
    const bound = ['window', 'door', 'radiator'].includes(el.type);
    if (bound) {
      const r = wallElementRect(el, room);
      const door = el.type === 'door' ? doorArc(el, room) : '';
      return `
        <g data-kind="wallElement" data-id="${el.id}" style="cursor:grab">
          <rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="3" fill="${el.color}" stroke="${selectedClass ? '#2563eb' : '#0f172a'}" stroke-width="${selectedClass ? 3 : 1.2}" />
          ${door}
          <text class="tiny" x="${r.x + r.width / 2}" y="${r.y - 8}" text-anchor="middle">${escapeHtml(el.name)} · ${el.widthCm} см</text>
        </g>`;
    }
    const x = Number.isFinite(el.xCm) ? el.xCm : 30;
    const y = Number.isFinite(el.yCm) ? el.yCm : 30;
    return `
      <g data-kind="wallElement" data-id="${el.id}" transform="translate(${x} ${y}) rotate(${el.rotation || 0} ${el.widthCm / 2} ${el.depthCm / 2})" style="cursor:grab">
        <rect width="${el.widthCm}" height="${el.depthCm}" rx="5" fill="${el.color}" stroke="${selectedClass ? '#2563eb' : 'rgba(15,23,42,.35)'}" stroke-width="${selectedClass ? 3 : 1.2}" />
        <text class="tiny" x="${el.widthCm / 2}" y="${el.depthCm / 2}" dominant-baseline="middle" text-anchor="middle">${escapeHtml(el.name)}</text>
      </g>`;
  }

  function renderObject(obj, room, analysis) {
    const isSelected = selected?.kind === 'object' && selected.id === obj.id;
    const bad = analysis.conflictIds.has(obj.id) || analysis.outOfBoundsIds.has(obj.id);
    const bbox = objectBBox(obj);
    const labels = isSelected && room.settings.showLabels ? `
      <g class="label">
        <line x1="${bbox.minX}" y1="${bbox.minY - 16}" x2="${bbox.maxX}" y2="${bbox.minY - 16}" stroke="#2563eb" />
        <text x="${(bbox.minX + bbox.maxX) / 2}" y="${bbox.minY - 22}" text-anchor="middle">${obj.widthCm}×${obj.depthCm} см</text>
        <text x="${obj.xCm + obj.widthCm / 2}" y="${obj.yCm + obj.depthCm + 20}" text-anchor="middle">X ${Math.round(obj.xCm)} · Y ${Math.round(obj.yCm)}</text>
      </g>` : '';
    return `
      ${labels}
      <g data-kind="object" data-id="${obj.id}" transform="translate(${obj.xCm} ${obj.yCm}) rotate(${obj.rotation || 0} ${obj.widthCm / 2} ${obj.depthCm / 2})" style="cursor:${obj.locked ? 'not-allowed' : 'grab'}" opacity="${obj.locked ? .68 : 1}">
        <rect width="${obj.widthCm}" height="${obj.depthCm}" rx="6" fill="${obj.color}" filter="url(#shadow)" stroke="${bad ? '#ef4444' : isSelected ? '#2563eb' : 'rgba(15,23,42,.25)'}" stroke-width="${bad || isSelected ? 3 : 1.2}" />
        <text class="object-text" x="${obj.widthCm / 2}" y="${obj.depthCm / 2 - 5}" dominant-baseline="middle" text-anchor="middle" font-size="${Math.min(18, Math.max(9, obj.widthCm / 8))}">${escapeHtml(obj.icon)} ${escapeHtml(obj.name)}</text>
        <text class="object-text" x="${obj.widthCm / 2}" y="${obj.depthCm / 2 + 13}" dominant-baseline="middle" text-anchor="middle" font-size="${Math.min(13, Math.max(8, obj.widthCm / 11))}">${obj.widthCm}×${obj.depthCm}</text>
      </g>`;
  }

  function renderProperties(project, analysis) {
    const object = selected?.kind === 'object' ? project.objects.find((o) => o.id === selected.id) : null;
    const wall = selected?.kind === 'wallElement' ? project.wallElements.find((el) => el.id === selected.id) : null;
    const roomArea = project.room.widthCm * project.room.heightCm;
    const occupied = project.objects.reduce((sum, obj) => sum + obj.widthCm * obj.depthCm, 0);
    return `
      <aside class="sidebar right ${rightOpen ? '' : 'closed'}" id="rightPanel">
        <div>
          <h2 class="panel-title">Свойства</h2>
          <p class="panel-subtitle">Кликни на объект, окно, дверь или пустое поле комнаты.</p>
        </div>
        <div class="scroll">
          ${object ? renderObjectProps(object) : wall ? renderWallProps(wall) : renderRoomProps(project.room, project.name)}
          <section class="section">
            <h3>Статистика</h3>
            <div class="stat-grid">
              <div class="stat"><div class="stat-label">Площадь</div><div class="stat-value">${areaText(roomArea)}</div></div>
              <div class="stat"><div class="stat-label">Занято</div><div class="stat-value">${areaText(occupied)}</div></div>
              <div class="stat"><div class="stat-label">Свободно</div><div class="stat-value">${areaText(Math.max(0, roomArea - occupied))}</div></div>
              <div class="stat"><div class="stat-label">Предметов</div><div class="stat-value">${project.objects.length}</div></div>
            </div>
            ${analysis.warnings.length ? `<div class="warning"><b>Конфликты:</b><ul>${analysis.warnings.slice(0, 6).map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul></div>` : '<div class="small muted">Конфликтов нет.</div>'}
          </section>
          <section class="section">
            <h3>Объекты на плане</h3>
            ${project.objects.length ? project.objects.map((obj) => `<button class="btn" style="width:100%;text-align:left" data-action="select-object" data-id="${obj.id}">${escapeHtml(obj.name)} · ${obj.widthCm}×${obj.depthCm}</button>`).join('') : '<div class="small muted">Пока нет предметов.</div>'}
          </section>
        </div>
      </aside>
    `;
  }

  function inputField(label, key, value, type = 'number', extra = '') {
    return `<label class="field">${label}<input class="input" data-prop="${key}" type="${type}" value="${escapeHtml(value)}" ${extra} /></label>`;
  }

  function selectField(label, key, value, options) {
    return `<label class="field">${label}<select class="select" data-prop="${key}">${options.map((opt) => `<option value="${opt.value}" ${opt.value === value ? 'selected' : ''}>${opt.label}</option>`).join('')}</select></label>`;
  }

  function renderRoomProps(room, name) {
    return `
      <section class="section" data-props="room">
        <h3>Помещение</h3>
        ${inputField('Название', 'name', name, 'text')}
        <div class="grid2">${inputField('Длина, см', 'widthCm', room.widthCm)}${inputField('Ширина, см', 'heightCm', room.heightCm)}</div>
        <div class="grid2">${inputField('Толщина стен, см', 'wallThicknessCm', room.wallThicknessCm)}${inputField('Шаг сетки, см', 'gridSizeCm', room.gridSizeCm)}</div>
        ${toggleField('showGrid', 'Показывать сетку', room.settings.showGrid)}
        ${toggleField('showLabels', 'Подписи размеров', room.settings.showLabels)}
        ${toggleField('snapToGrid', 'Привязка к сетке', room.settings.snapToGrid)}
        ${toggleField('snapToWalls', 'Привязка к стенам', room.settings.snapToWalls)}
        ${toggleField('snapToObjects', 'Привязка к объектам', room.settings.snapToObjects)}
      </section>`;
  }

  function toggleField(key, label, checked) {
    return `<label class="row" style="justify-content:space-between;border:1px solid var(--border);background:#fff;border-radius:13px;padding:9px 11px"><span class="small">${label}</span><input data-prop="${key}" type="checkbox" ${checked ? 'checked' : ''} /></label>`;
  }

  function renderObjectProps(obj) {
    return `
      <section class="section" data-props="object" data-id="${obj.id}">
        <div class="row" style="justify-content:space-between"><h3>Предмет</h3><b class="small">${areaText(obj.widthCm * obj.depthCm)}</b></div>
        ${inputField('Название', 'name', obj.name, 'text')}
        <div class="grid2">${inputField('Ширина, см', 'widthCm', obj.widthCm)}${inputField('Глубина, см', 'depthCm', obj.depthCm)}</div>
        <div class="grid2">${inputField('Высота, см', 'heightCm', obj.heightCm)}${inputField('Слой', 'layer', obj.layer || 0)}</div>
        <div class="grid2">${inputField('X, см', 'xCm', obj.xCm)}${inputField('Y, см', 'yCm', obj.yCm)}</div>
        ${inputField('Поворот, °', 'rotation', obj.rotation || 0)}
        <label class="field">Цвет<input class="input" data-prop="color" type="color" value="${obj.color}" /></label>
        <label class="field">Комментарий<textarea class="textarea" data-prop="notes">${escapeHtml(obj.notes || '')}</textarea></label>
        ${toggleField('locked', 'Заблокировать', !!obj.locked)}
        <div class="row wrap"><button class="btn" data-action="rotate" data-angle="15">+15°</button><button class="btn" data-action="rotate" data-angle="45">+45°</button><button class="btn" data-action="rotate" data-angle="90">+90°</button><button class="btn" data-action="rotate" data-angle="reset">0°</button></div>
        <div class="row wrap"><button class="btn" data-action="copy-selected">Копировать</button><button class="btn danger" data-action="delete-selected">Удалить</button></div>
      </section>`;
  }

  function renderWallProps(el) {
    return `
      <section class="section" data-props="wallElement" data-id="${el.id}">
        <h3>Архитектурный элемент</h3>
        ${inputField('Название', 'name', el.name, 'text')}
        ${selectField('Тип', 'type', el.type, ['window','door','radiator','column','niche','protrusion','partition','socket','switch'].map((x) => ({ value:x, label:x })))}
        ${selectField('Стена', 'wall', el.wall, [{value:'top',label:'Верхняя'}, {value:'right',label:'Правая'}, {value:'bottom',label:'Нижняя'}, {value:'left',label:'Левая'}])}
        <div class="grid2">${inputField('Отступ, см', 'offsetCm', el.offsetCm)}${inputField('Ширина, см', 'widthCm', el.widthCm)}</div>
        <div class="grid2">${inputField('Глубина, см', 'depthCm', el.depthCm)}${inputField('Высота, см', 'heightCm', el.heightCm)}</div>
        <div class="grid2">${inputField('X, см', 'xCm', el.xCm || 0)}${inputField('Y, см', 'yCm', el.yCm || 0)}</div>
        ${inputField('Поворот, °', 'rotation', el.rotation || 0)}
        <label class="field">Цвет<input class="input" data-prop="color" type="color" value="${el.color}" /></label>
        ${selectField('Открывание двери', 'direction', el.direction || 'right', [{value:'right',label:'Вправо'}, {value:'left',label:'Влево'}])}
        ${toggleField('locked', 'Заблокировать', !!el.locked)}
        <div class="row wrap"><button class="btn" data-action="copy-selected">Копировать</button><button class="btn danger" data-action="delete-selected">Удалить</button></div>
      </section>`;
  }

  function bindEvents() {
    document.querySelectorAll('[data-action]').forEach((element) => {
      element.addEventListener('click', (event) => {
        const target = event.currentTarget;
        handleAction(target.dataset.action, target.dataset);
      });
    });
    const projectName = document.getElementById('projectName');
    if (projectName) projectName.addEventListener('change', (e) => renameProject(e.target.value));
    const projectSelect = document.getElementById('projectSelect');
    if (projectSelect) projectSelect.addEventListener('change', (e) => { activeId = e.target.value; selected = { kind: 'room', id: activeProject().room.id }; history = []; future = []; persist(); render(); });
    const fileInput = document.getElementById('jsonInput');
    if (fileInput) fileInput.addEventListener('change', importJson);
    const search = document.getElementById('librarySearch');
    const type = document.getElementById('libraryType');
    if (search) search.addEventListener('input', filterLibrary);
    if (type) type.addEventListener('change', filterLibrary);
    document.querySelectorAll('[data-props] [data-prop]').forEach((el) => {
      el.addEventListener('change', handlePropChange);
      if (el.type === 'text' || el.tagName === 'TEXTAREA') el.addEventListener('input', debounce(handlePropChange, 250));
    });
    const svg = document.getElementById('plannerSvg');
    if (svg) {
      svg.addEventListener('pointerdown', onPointerDown);
      svg.addEventListener('pointermove', onPointerMove);
      svg.addEventListener('pointerup', onPointerUp);
      svg.addEventListener('pointerleave', onPointerUp);
    }
  }

  function debounce(fn, delay) {
    let timer;
    return function (event) {
      clearTimeout(timer);
      const value = event;
      timer = setTimeout(() => fn(value), delay);
    };
  }

  function handleAction(action, data = {}) {
    const project = activeProject();
    const library = [...standardLibrary, ...project.customLibrary];
    if (action === 'new-project') newProject();
    if (action === 'delete-project') deleteProject();
    if (action === 'undo') undo();
    if (action === 'redo') redo();
    if (action === 'import-json') document.getElementById('jsonInput')?.click();
    if (action === 'export-json') downloadJson(project);
    if (action === 'export-png') exportPng();
    if (action === 'zoom-out') zoom(-0.15);
    if (action === 'zoom-in') zoom(0.15);
    if (action === 'fit-plan') fitPlan();
    if (action === 'toggle-grid') patchProject((p) => { p.room.settings.showGrid = !p.room.settings.showGrid; }, false);
    if (action === 'toggle-left') { leftOpen = !leftOpen; render(); }
    if (action === 'toggle-right') { rightOpen = !rightOpen; render(); }
    if (action === 'add-lib') {
      const source = library.find((item) => item.id === data.id);
      if (source) addObjectFromLibrary(source);
    }
    if (action === 'open-item-modal') openItemModal();
    if (action === 'open-wall-modal') openWallModal();
    if (action === 'delete-selected') deleteSelected();
    if (action === 'copy-selected') copySelected();
    if (action === 'select-object') { selected = { kind: 'object', id: data.id }; render(); }
    if (action === 'rotate') rotateSelected(data.angle);
  }

  function renameProject(name) {
    patchProject((p) => { p.name = name || 'Без названия'; p.room.name = p.name; }, false);
  }

  function newProject() {
    const next = createProject(`Проект ${projects.length + 1}`);
    projects.push(next);
    activeId = next.id;
    selected = { kind: 'room', id: next.room.id };
    history = [];
    future = [];
    persist();
    render();
    showToast('Создан новый проект');
  }

  function deleteProject() {
    if (projects.length <= 1) return showToast('Нельзя удалить единственный проект');
    const project = activeProject();
    if (!confirm(`Удалить проект «${project.name}»?`)) return;
    projects = projects.filter((p) => p.id !== project.id);
    activeId = projects[0].id;
    selected = { kind: 'room', id: projects[0].room.id };
    history = [];
    future = [];
    persist();
    render();
    showToast('Проект удален');
  }

  function undo() {
    const prev = history.pop();
    if (!prev) return;
    future.unshift(structuredClone(activeProject()));
    projects = projects.map((p) => (p.id === prev.id ? prev : p));
    selected = { kind: 'room', id: prev.room.id };
    persist();
    render();
    showToast('Отменено');
  }

  function redo() {
    const next = future.shift();
    if (!next) return;
    history.push(structuredClone(activeProject()));
    projects = projects.map((p) => (p.id === next.id ? next : p));
    selected = { kind: 'room', id: next.room.id };
    persist();
    render();
    showToast('Повторено');
  }

  function addObjectFromLibrary(source) {
    const project = activeProject();
    const object = {
      ...structuredClone(source),
      id: uid('obj'),
      sourceLibraryId: source.id,
      xCm: Math.max(10, project.room.widthCm / 2 - source.widthCm / 2),
      yCm: Math.max(10, project.room.heightCm / 2 - source.depthCm / 2),
      rotation: 0,
      locked: false,
      layer: 10
    };
    patchProject((p) => { p.objects.push(object); });
    selected = { kind: 'object', id: object.id };
    render();
    showToast('Предмет добавлен на план');
  }

  function deleteSelected() {
    if (!selected || selected.kind === 'room') return;
    patchProject((p) => {
      if (selected.kind === 'object') p.objects = p.objects.filter((o) => o.id !== selected.id);
      if (selected.kind === 'wallElement') p.wallElements = p.wallElements.filter((el) => el.id !== selected.id);
    });
    selected = { kind: 'room', id: activeProject().room.id };
    render();
    showToast('Удалено');
  }

  function copySelected() {
    const project = activeProject();
    if (!selected || selected.kind === 'room') return;
    if (selected.kind === 'object') clipboard = structuredClone(project.objects.find((o) => o.id === selected.id));
    if (selected.kind === 'wallElement') clipboard = structuredClone(project.wallElements.find((el) => el.id === selected.id));
    showToast('Скопировано');
  }

  function pasteClipboard() {
    if (!clipboard) return;
    if (clipboard.icon !== undefined) {
      const copy = { ...structuredClone(clipboard), id: uid('obj'), name: `${clipboard.name} копия`, xCm: clipboard.xCm + 20, yCm: clipboard.yCm + 20 };
      patchProject((p) => { p.objects.push(copy); });
      selected = { kind: 'object', id: copy.id };
    } else {
      const copy = { ...structuredClone(clipboard), id: uid('wall'), name: `${clipboard.name} копия`, offsetCm: clipboard.offsetCm + 20, xCm: (clipboard.xCm || 20) + 20, yCm: (clipboard.yCm || 20) + 20 };
      patchProject((p) => { p.wallElements.push(copy); });
      selected = { kind: 'wallElement', id: copy.id };
    }
    render();
    showToast('Вставлено');
  }

  function rotateSelected(angle) {
    if (selected?.kind !== 'object') return;
    patchProject((p) => {
      const obj = p.objects.find((o) => o.id === selected.id);
      if (!obj) return;
      obj.rotation = angle === 'reset' ? 0 : ((obj.rotation || 0) + Number(angle)) % 360;
    });
  }

  function zoom(delta) {
    patchProject((p) => { p.room.settings.zoom = clamp((p.room.settings.zoom + delta).toFixed(2), 0.35, 4); }, false);
  }

  function fitPlan() {
    patchProject((p) => { p.room.settings.zoom = 1; p.room.settings.panX = 0; p.room.settings.panY = 0; }, false);
  }

  function handlePropChange(event) {
    const input = event.target;
    const section = input.closest('[data-props]');
    if (!section) return;
    const scope = section.dataset.props;
    const key = input.dataset.prop;
    const raw = input.type === 'checkbox' ? input.checked : input.value;
    const value = input.type === 'number' ? Number(raw) : raw;
    patchProject((p) => {
      if (scope === 'room') {
        if (key === 'name') { p.name = String(value || 'Без названия'); p.room.name = p.name; return; }
        if (['showGrid', 'showLabels', 'snapToGrid', 'snapToWalls', 'snapToObjects'].includes(key)) { p.room.settings[key] = Boolean(raw); return; }
        p.room[key] = Math.max(key === 'gridSizeCm' ? 1 : 0, Number(value) || 0);
      }
      if (scope === 'object') {
        const obj = p.objects.find((o) => o.id === section.dataset.id);
        if (!obj) return;
        obj[key] = input.type === 'checkbox' ? Boolean(raw) : input.type === 'number' ? Number(value) : String(value);
      }
      if (scope === 'wallElement') {
        const el = p.wallElements.find((w) => w.id === section.dataset.id);
        if (!el) return;
        el[key] = input.type === 'checkbox' ? Boolean(raw) : input.type === 'number' ? Number(value) : String(value);
      }
    }, false);
  }

  function filterLibrary() {
    const query = (document.getElementById('librarySearch')?.value || '').toLowerCase();
    const type = document.getElementById('libraryType')?.value || 'all';
    document.querySelectorAll('[data-lib-card]').forEach((card) => {
      const okType = type === 'all' || card.dataset.type === type;
      const okName = (card.dataset.name || '').includes(query);
      card.style.display = okType && okName ? '' : 'none';
    });
  }

  function openItemModal() {
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal">
        <div class="modal-head"><div><h2>Создать предмет</h2><p class="panel-subtitle">Предмет сохранится в библиотеке проекта.</p></div><button class="btn" data-close>✕</button></div>
        <div class="grid2">
          ${inputField('Название', 'name', 'Новый предмет', 'text')}
          ${selectField('Тип', 'type', 'custom', ['custom','table','chair','wardrobe','sofa','mirror','radiator','cabinet','armchair','decor','equipment'].map((x) => ({ value:x, label:x })))}
          ${inputField('Ширина, см', 'widthCm', 100)}${inputField('Глубина, см', 'depthCm', 50)}
          ${inputField('Высота, см', 'heightCm', 80)}${inputField('Иконка', 'icon', '□', 'text', 'maxlength="2"')}
          <label class="field">Цвет<input class="input" data-prop="color" type="color" value="#2563eb" /></label>
          <label class="field">Комментарий<textarea class="textarea" data-prop="notes"></textarea></label>
        </div>
        <div class="row wrap" style="margin-top:14px"><button class="btn primary" data-save>Сохранить</button><button class="btn" data-close>Отмена</button></div>
      </div>`;
    document.body.appendChild(modal);
    modal.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', () => modal.remove()));
    modal.querySelector('[data-save]').addEventListener('click', () => {
      const values = modalValues(modal);
      const custom = item(uid('lib'), values.name || 'Новый предмет', values.type || 'custom', Number(values.widthCm) || 1, Number(values.depthCm) || 1, Number(values.heightCm) || 0, values.color || '#2563eb', values.icon || '□', false, true, values.notes || '');
      patchProject((p) => { p.customLibrary.push(custom); });
      modal.remove();
      showToast('Предмет создан');
    });
  }

  function openWallModal() {
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal">
        <div class="modal-head"><div><h2>Архитектурный элемент</h2><p class="panel-subtitle">Окна, двери и радиаторы привязываются к стенам. Остальное можно двигать по плану.</p></div><button class="btn" data-close>✕</button></div>
        <div class="grid2">
          ${inputField('Название', 'name', 'Колонна', 'text')}
          ${selectField('Тип', 'type', 'column', ['window','door','radiator','column','niche','protrusion','partition','socket','switch'].map((x) => ({ value:x, label:x })))}
          ${selectField('Стена', 'wall', 'top', [{value:'top',label:'Верхняя'}, {value:'right',label:'Правая'}, {value:'bottom',label:'Нижняя'}, {value:'left',label:'Левая'}])}
          ${inputField('Отступ от угла, см', 'offsetCm', 50)}
          ${inputField('Ширина, см', 'widthCm', 80)}${inputField('Глубина, см', 'depthCm', 40)}
          ${inputField('Высота, см', 'heightCm', 260)}${inputField('X, см', 'xCm', 40)}
          ${inputField('Y, см', 'yCm', 40)}${inputField('Поворот, °', 'rotation', 0)}
          <label class="field">Цвет<input class="input" data-prop="color" type="color" value="#64748b" /></label>
          ${selectField('Открывание двери', 'direction', 'right', [{value:'right',label:'Вправо'}, {value:'left',label:'Влево'}])}
        </div>
        <div class="row wrap" style="margin-top:14px"><button class="btn primary" data-save>Добавить</button><button class="btn" data-close>Отмена</button></div>
      </div>`;
    document.body.appendChild(modal);
    modal.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', () => modal.remove()));
    modal.querySelector('[data-save]').addEventListener('click', () => {
      const values = modalValues(modal);
      const element = {
        id: uid('wall'), name: values.name || 'Элемент', type: values.type || 'column', wall: values.wall || 'top',
        offsetCm: Number(values.offsetCm) || 0, widthCm: Number(values.widthCm) || 1, depthCm: Number(values.depthCm) || 1,
        heightCm: Number(values.heightCm) || 0, xCm: Number(values.xCm) || 0, yCm: Number(values.yCm) || 0,
        rotation: Number(values.rotation) || 0, color: values.color || '#64748b', direction: values.direction || 'right'
      };
      patchProject((p) => { p.wallElements.push(element); });
      selected = { kind: 'wallElement', id: element.id };
      modal.remove();
      render();
      showToast('Элемент добавлен');
    });
  }

  function modalValues(modal) {
    const values = {};
    modal.querySelectorAll('[data-prop]').forEach((input) => { values[input.dataset.prop] = input.type === 'checkbox' ? input.checked : input.value; });
    return values;
  }

  function onPointerDown(event) {
    const svg = event.currentTarget;
    const target = event.target.closest('[data-kind]');
    const project = activeProject();
    if (target) {
      const kind = target.dataset.kind;
      const id = target.dataset.id;
      selected = { kind, id };
      const point = screenToSvg(svg, event);
      if (kind === 'object') {
        const obj = project.objects.find((o) => o.id === id);
        if (obj?.locked) { render(); return; }
        history.push(structuredClone(project)); future = [];
        drag = { kind, id, dx: point.x - obj.xCm, dy: point.y - obj.yCm };
      } else {
        const el = project.wallElements.find((w) => w.id === id);
        if (el?.locked) { render(); return; }
        history.push(structuredClone(project)); future = [];
        drag = { kind, id, dx: point.x - (el.xCm || 0), dy: point.y - (el.yCm || 0) };
      }
      svg.setPointerCapture(event.pointerId);
      render();
      return;
    }
    if (event.target.dataset.empty) {
      selected = { kind: 'room', id: project.room.id };
      drag = { kind: 'pan', startX: event.clientX, startY: event.clientY, panX: project.room.settings.panX, panY: project.room.settings.panY };
      render();
    }
  }

  function onPointerMove(event) {
    if (!drag) return;
    const svg = event.currentTarget;
    const project = activeProject();
    if (drag.kind === 'pan') {
      const rect = svg.getBoundingClientRect();
      const zoom = clamp(project.room.settings.zoom, 0.35, 4);
      const cmPerPxX = (project.room.widthCm + PAD * 2) / zoom / rect.width;
      const cmPerPxY = (project.room.heightCm + PAD * 2) / zoom / rect.height;
      patchProject((p) => { p.room.settings.panX = drag.panX - (event.clientX - drag.startX) * cmPerPxX; p.room.settings.panY = drag.panY - (event.clientY - drag.startY) * cmPerPxY; }, false);
      return;
    }
    const point = screenToSvg(svg, event);
    if (drag.kind === 'object') {
      patchProject((p) => {
        const obj = p.objects.find((o) => o.id === drag.id);
        if (!obj) return;
        obj.xCm = point.x - drag.dx;
        obj.yCm = point.y - drag.dy;
        snapObject(obj, p);
      }, false);
    }
    if (drag.kind === 'wallElement') {
      patchProject((p) => {
        const el = p.wallElements.find((w) => w.id === drag.id);
        if (!el) return;
        if (['window', 'door', 'radiator'].includes(el.type)) {
          let offset = el.offsetCm;
          if (el.wall === 'top') offset = point.x;
          if (el.wall === 'right') offset = point.y;
          if (el.wall === 'bottom') offset = p.room.widthCm - point.x;
          if (el.wall === 'left') offset = p.room.heightCm - point.y;
          if (p.room.settings.snapToGrid) offset = roundTo(offset, p.room.gridSizeCm);
          el.offsetCm = clamp(Math.round(offset), 0, Math.max(0, wallLength(el.wall, p.room) - el.widthCm));
        } else {
          el.xCm = p.room.settings.snapToGrid ? roundTo(point.x - drag.dx, p.room.gridSizeCm) : Math.round(point.x - drag.dx);
          el.yCm = p.room.settings.snapToGrid ? roundTo(point.y - drag.dy, p.room.gridSizeCm) : Math.round(point.y - drag.dy);
        }
      }, false);
    }
  }

  function onPointerUp() {
    drag = null;
  }

  function screenToSvg(svg, event) {
    const pt = svg.createSVGPoint();
    pt.x = event.clientX;
    pt.y = event.clientY;
    return pt.matrixTransform(svg.getScreenCTM().inverse());
  }

  function snapObject(obj, project) {
    const { room } = project;
    if (room.settings.snapToGrid) {
      obj.xCm = roundTo(obj.xCm, room.gridSizeCm);
      obj.yCm = roundTo(obj.yCm, room.gridSizeCm);
    }
    if (room.settings.snapToWalls) {
      const t = Math.max(8, room.gridSizeCm);
      if (Math.abs(obj.xCm) <= t) obj.xCm = 0;
      if (Math.abs(obj.yCm) <= t) obj.yCm = 0;
      if (Math.abs(room.widthCm - (obj.xCm + obj.widthCm)) <= t) obj.xCm = room.widthCm - obj.widthCm;
      if (Math.abs(room.heightCm - (obj.yCm + obj.depthCm)) <= t) obj.yCm = room.heightCm - obj.depthCm;
    }
    obj.xCm = Math.round(obj.xCm * 10) / 10;
    obj.yCm = Math.round(obj.yCm * 10) / 10;
  }

  function objectCorners(obj) {
    const cx = obj.xCm + obj.widthCm / 2;
    const cy = obj.yCm + obj.depthCm / 2;
    const rad = ((obj.rotation || 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return [
      [obj.xCm, obj.yCm], [obj.xCm + obj.widthCm, obj.yCm], [obj.xCm + obj.widthCm, obj.yCm + obj.depthCm], [obj.xCm, obj.yCm + obj.depthCm]
    ].map(([x, y]) => ({ x: cx + (x - cx) * cos - (y - cy) * sin, y: cy + (x - cx) * sin + (y - cy) * cos }));
  }

  function objectBBox(obj) {
    const pts = objectCorners(obj);
    return pts.reduce((box, p) => ({ minX: Math.min(box.minX, p.x), minY: Math.min(box.minY, p.y), maxX: Math.max(box.maxX, p.x), maxY: Math.max(box.maxY, p.y) }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
  }

  function boxesIntersect(a, b) {
    return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
  }

  function analyze(project) {
    const conflictIds = new Set();
    const outOfBoundsIds = new Set();
    const warnings = [];
    const boxes = project.objects.map((obj) => ({ obj, box: objectBBox(obj) }));
    boxes.forEach(({ obj, box }) => {
      if (box.minX < 0 || box.minY < 0 || box.maxX > project.room.widthCm || box.maxY > project.room.heightCm) {
        outOfBoundsIds.add(obj.id);
        warnings.push(`«${obj.name}» выходит за границы помещения`);
      }
    });
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        if (boxesIntersect(boxes[i].box, boxes[j].box)) {
          conflictIds.add(boxes[i].obj.id);
          conflictIds.add(boxes[j].obj.id);
          warnings.push(`«${boxes[i].obj.name}» пересекается с «${boxes[j].obj.name}»`);
        }
      }
    }
    return { conflictIds, outOfBoundsIds, warnings };
  }

  function wallLength(wall, room) {
    return wall === 'top' || wall === 'bottom' ? room.widthCm : room.heightCm;
  }

  function wallElementRect(el, room) {
    const depth = el.depthCm || 10;
    if (el.wall === 'top') return { x: el.offsetCm, y: -depth / 2, width: el.widthCm, height: depth };
    if (el.wall === 'right') return { x: room.widthCm - depth / 2, y: el.offsetCm, width: depth, height: el.widthCm };
    if (el.wall === 'bottom') return { x: room.widthCm - el.offsetCm - el.widthCm, y: room.heightCm - depth / 2, width: el.widthCm, height: depth };
    return { x: -depth / 2, y: room.heightCm - el.offsetCm - el.widthCm, width: depth, height: el.widthCm };
  }

  function wallPoint(el, room) {
    if (el.wall === 'top') return { x: el.offsetCm, y: 0 };
    if (el.wall === 'right') return { x: room.widthCm, y: el.offsetCm };
    if (el.wall === 'bottom') return { x: room.widthCm - el.offsetCm, y: room.heightCm };
    return { x: 0, y: room.heightCm - el.offsetCm };
  }

  function doorArc(el, room) {
    const p = wallPoint(el, room);
    const r = el.widthCm;
    let d = '';
    if (el.wall === 'top') d = `M ${p.x} ${p.y} L ${p.x} ${p.y + r} A ${r} ${r} 0 0 ${el.direction === 'right' ? 1 : 0} ${el.direction === 'right' ? p.x + r : p.x - r} ${p.y}`;
    if (el.wall === 'bottom') d = `M ${p.x} ${p.y} L ${p.x} ${p.y - r} A ${r} ${r} 0 0 ${el.direction === 'right' ? 0 : 1} ${el.direction === 'right' ? p.x - r : p.x + r} ${p.y}`;
    if (el.wall === 'left') d = `M ${p.x} ${p.y} L ${p.x + r} ${p.y} A ${r} ${r} 0 0 ${el.direction === 'right' ? 0 : 1} ${p.x} ${el.direction === 'right' ? p.y - r : p.y + r}`;
    if (el.wall === 'right') d = `M ${p.x} ${p.y} L ${p.x - r} ${p.y} A ${r} ${r} 0 0 ${el.direction === 'right' ? 1 : 0} ${p.x} ${el.direction === 'right' ? p.y + r : p.y - r}`;
    return `<path class="door-arc" d="${d}" />`;
  }

  function importJson(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = normalizeProject(JSON.parse(String(reader.result)));
        projects.push(imported);
        activeId = imported.id;
        selected = { kind: 'room', id: imported.room.id };
        history = []; future = [];
        persist(); render(); showToast('Проект импортирован');
      } catch {
        showToast('Не удалось импортировать JSON');
      }
      event.target.value = '';
    };
    reader.readAsText(file);
  }

  function downloadJson(project) {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${project.name.replace(/\s+/g, '_')}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showToast('JSON экспортирован');
  }

  function exportPng() {
    const svg = document.getElementById('plannerSvg');
    if (!svg) return;
    const clone = svg.cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const style = document.createElement('style');
    style.textContent = document.querySelector('style')?.textContent || '';
    clone.insertBefore(style, clone.firstChild);
    const raw = new XMLSerializer().serializeToString(clone);
    const url = URL.createObjectURL(new Blob([raw], { type: 'image/svg+xml;charset=utf-8' }));
    const img = new Image();
    img.onload = () => {
      const rect = svg.getBoundingClientRect();
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1200, Math.round(rect.width * 2));
      canvas.height = Math.max(800, Math.round(rect.height * 2));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png');
      link.download = `${activeProject().name.replace(/\s+/g, '_')}.png`;
      link.click();
      showToast('PNG экспортирован');
    };
    img.onerror = () => showToast('PNG экспорт недоступен в этом браузере');
    img.src = url;
  }

  function showToast(text) {
    clearTimeout(toastTimer);
    document.querySelector('.toast')?.remove();
    const div = document.createElement('div');
    div.className = 'toast';
    div.textContent = text;
    document.body.appendChild(div);
    toastTimer = setTimeout(() => div.remove(), 2600);
  }

  window.addEventListener('keydown', (event) => {
    const tag = document.activeElement?.tagName;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
    if (event.key === 'Delete' || event.key === 'Backspace') deleteSelected();
    if (event.key === 'Escape') { selected = { kind: 'room', id: activeProject().room.id }; render(); }
    if (event.key.toLowerCase() === 'r') rotateSelected('90');
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') { event.preventDefault(); copySelected(); }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v') { event.preventDefault(); pasteClipboard(); }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); undo(); }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); }
  });
})();
