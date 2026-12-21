(() => {
  'use strict';

  const V3 = window.OfficeV3;
  const STORAGE_KEY = 'officeflow_workspace_v1';
  const DB_NAME = 'officeflow_attachments_v1';
  const DB_STORE = 'files';
  const ARTICLE_STAGES = [
    { id: 'topic', label: 'Topic', color: '#9b86e5', hint: 'Ideas to explore' },
    { id: 'doing', label: 'Doing', color: '#6a94d8', hint: 'Currently in progress' },
    { id: 'done', label: 'Done', color: '#55ad83', hint: 'Finished articles' }
  ];
  const $ = (id) => document.getElementById(id);
  const makeId = () => crypto.randomUUID();
  const todayISO = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  };

  let state = blankState();
  let busy = false;
  const cloud = window.officeFlowCloud;
  let viewMode = 'dashboard';
  let activeTab = 'tasks';
  let modalMode = null;
  let editingId = null;
  let toastTimer = null;
  let attachmentDbPromise = null, previousFocus = null;

  function blankState() { return V3.normalizeWorkspace({projects:[]}); }
  function normaliseProject(project) {
    const p = project && typeof project === 'object' ? project : {};
    p.id=String(p.id||makeId()); p.name=String(p.name||'Untitled project'); p.description=String(p.description||'');
    if (!Array.isArray(p.tasks)) p.tasks = [];
    if (!Array.isArray(p.articles)) p.articles = [];
    // Migrate legacy Blog Tracker records into Articles without discarding the
    // original workflow label. Pending becomes Topic, Live becomes Done, and
    // intermediate production stages become Doing.
    if (Array.isArray(p.blogs) && p.blogs.length) {
      const migratedIds = new Set(p.articles.filter(Boolean).map(item => item.id).filter(Boolean));
      const oldArticles = p.blogs.filter(item => item && typeof item==='object' && (!item.id || !migratedIds.has(item.id))).map(item => {
        const oldStatus = String(item.status || 'pending').toLowerCase().replaceAll(' ', '-');
        const status = oldStatus === 'pending' ? 'topic' : oldStatus === 'live' ? 'done' : 'doing';
        return { ...item, status, previousWorkflowStage: item.previousWorkflowStage || oldStatus };
      });
      p.articles.push(...oldArticles);
    }
    if (!Array.isArray(p.research)) p.research = [];
    if (!Array.isArray(p.audits)) p.audits = [];
    if (!Array.isArray(p.strategies)) p.strategies = [];
    for(const c of ['tasks','articles','research','audits','strategies']){
      p[c] = p[c].filter(i=>i&&typeof i==='object').map(i=>{
        i.id=String(i.id||makeId()); i.title=String(i.title||'Untitled'); i.description=String(i.description||'');
        i.notes=String(i.notes||'');i.url=String(i.url||'');i.updatedAt=String(i.updatedAt||'');i.createdAt=String(i.createdAt||'');
        if(Array.isArray(i.attachments)) i.attachments=i.attachments.filter(f=>f&&typeof f==='object'&&f.id).map(f=>({id:String(f.id),name:String(f.name||'attachment'),type:String(f.type||'application/octet-stream'),size:Math.max(0,Number(f.size)||0)}));
        return i;
      });
    }
    p.tasks.forEach(t => { if (typeof t.done !== 'boolean') t.done = false; });
    p.articles.forEach(a => { if (!ARTICLE_STAGES.some(s => s.id === a.status)) a.status = 'topic'; });
    p.audits.forEach(a => { a.type=String(a.type||'Other'); a.severity=['low','medium','high','critical'].includes(a.severity)?a.severity:'medium'; a.status=['open','investigating','resolved'].includes(a.status)?a.status:'open'; });
    p.strategies.forEach(a => { a.category=String(a.category||'Other'); a.status=['idea','planned','in-progress','implemented'].includes(a.status)?a.status:'idea'; });
    p.research.forEach(r => { if (!Array.isArray(r.attachments)) r.attachments = []; });
    p.audits.forEach(a => { if (!Array.isArray(a.attachments)) a.attachments = []; });
    p.strategies.forEach(st => { if (!Array.isArray(st.attachments)) st.attachments = []; });
    delete p.blogs;
    return V3.normalizeProject(p);
  }
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return blankState();
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.projects)) return blankState();
      parsed.projects = parsed.projects.map(normaliseProject);
      parsed.version = 3;
      return parsed;
    } catch (error) {
      console.warn('Could not load saved workspace:', error);
      return blankState();
    }
  }
  function saveState() {
    return cloud.save(state);
  }
  function activeProject() { return state.projects.find(p => p.id === state.activeProjectId) || null; }
  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
  function formatDate(value) {
    if (!value) return '';
    const date = new Date(`${String(value).slice(0,10)}T00:00:00`);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function showToast(message) {
    const toast = $('toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3000);
  }
  function safeHttpUrl(value) {
    if (!value) return '';
    try {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
    } catch { return ''; }
  }
  function openProject(id) {
    if (!state.projects.some(p => p.id === id && !p.archived)) return;
    state.activeProjectId = id;
    viewMode = 'project';
    activeTab = 'tasks';
    render();
    $('sidebar').classList.remove('open');
  }
  function goHome() {
    viewMode = 'dashboard';
    render();
    $('sidebar').classList.remove('open');
  }

  function render() {
    renderProjects();
    const project = viewMode === 'project' ? activeProject() : null;
    if (viewMode === 'project' && !project) viewMode = 'dashboard';
    const showProject = viewMode === 'project' && !!project;
    const showDashboard = ['dashboard','projects'].includes(viewMode) && state.projects.some(p=>!p.archived);
    $('welcomeScreen').classList.toggle('hidden', !['dashboard','projects'].includes(viewMode)||state.projects.some(p=>!p.archived));
    $('dashboardScreen').classList.toggle('hidden', !showDashboard);
    $('projectScreen').classList.toggle('hidden', !showProject);
    $('breadcrumbProject').textContent = showProject ? project.name : ({projects:'Projects',day:'My Day',calendar:'Calendar',seo:'SEO Performance',files:'File Manager',reports:'Reports',trash:'Archive & Trash',settings:'Settings'}[viewMode]||'Projects');
    $('breadcrumbHome').classList.toggle('current', !showProject);
    if (showDashboard){renderDashboard();$('dashboardSummary').classList.toggle('hidden',viewMode==='projects');$('v3DashboardExtra').classList.toggle('hidden',viewMode==='projects');}
    V3.renderPage(viewMode);
    if (!showProject) return;

    $('projectTitle').textContent = project.name;
    $('projectDescription').textContent = project.description || 'Keep your work organised, one step at a time.';
    const openTasks = project.tasks.filter(t => !t.done).length;
    const doneTasks = project.tasks.filter(t => t.done).length;
    $('openTaskCount').textContent = openTasks;
    $('doneTaskCount').textContent = doneTasks;
    $('articleCount').textContent = project.articles.length;
    $('researchCount').textContent = project.research.length;
    $('auditCount').textContent = project.audits.length;
    $('strategyCount').textContent = project.strategies.length;
    $('tasksTabCount').textContent = project.tasks.length;
    $('articlesTabCount').textContent = project.articles.length;
    $('researchTabCount').textContent = project.research.length;
    $('auditTabCount').textContent = project.audits.length;
    $('strategyTabCount').textContent = project.strategies.length;

    $('tasksPanel').classList.toggle('hidden', activeTab !== 'tasks');
    $('articlesPanel').classList.toggle('hidden', activeTab !== 'articles');
    $('researchPanel').classList.toggle('hidden', activeTab !== 'research');
    $('auditPanel').classList.toggle('hidden', activeTab !== 'audit');
    $('strategyPanel').classList.toggle('hidden', activeTab !== 'strategy');
    V3.renderProjectExtras(project,activeTab);
    document.querySelectorAll('.workspace-tab').forEach(btn => {
      const active = btn.dataset.tab === activeTab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    const hints = {
      tasks: 'Drag tasks between To do and Done.',
      articles: 'Move each article from Topic to Doing to Done.',
      research: 'Keep competitor research, notes, and files together.',
      audit: 'Log project issues, attach evidence, and track fixes.',
      strategy: 'Keep project plans, decisions, and strategic ideas in one place.'
    };
    $('tabHint').textContent = hints[activeTab] || '';
    renderTasks(project);
    renderArticles(project);
    renderResearch(project);
    renderAudits(project);
    renderStrategies(project);
  }

  function renderProjects() {
    const active=state.projects.filter(p=>!p.archived);
    $('projectCount').textContent = active.length;
    $('allProjectsBtn').classList.toggle('current', viewMode === 'dashboard');
    const list = $('projectList');
    if (!active.length) {
      list.innerHTML = '<div class="sidebar-no-projects">No projects yet.<br>Create one to get started.</div>';
      return;
    }
    list.innerHTML = active.map(p => {
      const selected = viewMode === 'project' && p.id === state.activeProjectId;
      const open = p.tasks.filter(t => !t.done).length;
      return `<button class="project-item ${selected ? 'active' : ''}" data-project-id="${esc(p.id)}"><span class="project-folder">${esc((p.name || 'P').trim().slice(0,1).toUpperCase())}</span><span class="project-item-name">${esc(p.name)}</span><span class="project-item-meta">${open}</span></button>`;
    }).join('');
  }

  function renderDashboard() {
    const projects = state.projects.filter(p=>!p.archived);
    const tasks = projects.flatMap(p => p.tasks);
    const articles = projects.flatMap(p => p.articles);
    const research = projects.flatMap(p => p.research);
    const audits = projects.flatMap(p => p.audits);
    const strategies = projects.flatMap(p => p.strategies);
    const done = tasks.filter(t => t.done).length;
    $('dashboardSummary').innerHTML = `
      <div class="summary-card"><span class="summary-icon purple">▦</span><div><strong>${projects.length}</strong><small>Projects</small></div></div>
      <div class="summary-card"><span class="summary-icon blue">☑</span><div><strong>${tasks.filter(t => !t.done).length}</strong><small>Open tasks</small></div></div>
      <div class="summary-card"><span class="summary-icon green">✓</span><div><strong>${done}</strong><small>Completed</small></div></div>
      <div class="summary-card"><span class="summary-icon orange">▤</span><div><strong>${articles.length}</strong><small>Articles</small></div></div>
      <div class="summary-card"><span class="summary-icon blue">⌕</span><div><strong>${research.length}</strong><small>Research</small></div></div>
      <div class="summary-card"><span class="summary-icon red">!</span><div><strong>${audits.filter(a => a.status !== 'resolved').length}</strong><small>Open audit issues</small></div></div>
      <div class="summary-card"><span class="summary-icon violet">✦</span><div><strong>${strategies.length}</strong><small>Strategies</small></div></div>`;
    renderProjectCards();
  }

  function renderProjectCards() {
    const query = ($('projectSearch').value || '').trim().toLowerCase();
    const matches = state.projects.filter(p=>!p.archived).filter(p => `${p.name} ${p.description || ''}`.toLowerCase().includes(query));
    $('projectBrowserCount').textContent = `${matches.length} ${matches.length === 1 ? 'project' : 'projects'}`;
    $('dashboardEmpty').classList.toggle('hidden', matches.length > 0);
    $('projectGrid').innerHTML = matches.map(p => {
      const originalIndex = state.projects.findIndex(x => x.id === p.id);
      const totalTasks = p.tasks.length;
      const doneTasks = p.tasks.filter(t => t.done).length;
      const progress = totalTasks ? Math.round(doneTasks / totalTasks * 100) : 0;
      const openTasks = totalTasks - doneTasks;
      const theme = originalIndex % 5;
      return `<article class="project-card theme-${theme}" data-open-project="${esc(p.id)}" tabindex="0" role="button" aria-label="Open ${esc(p.name)}">
        <div class="project-card-top"><div class="project-card-mark">${esc((p.name || 'P').trim().slice(0,1).toUpperCase())}</div><span class="project-card-arrow">↗</span></div>
        <div class="project-card-main"><h3>${esc(p.name)}</h3><p>${esc(p.description || 'A place for your tasks, articles, research, audits, and strategy.')}</p></div>
        <div class="project-card-metrics"><span><b>${openTasks}</b> open tasks</span><span><b>${p.articles.length}</b> articles</span><span><b>${p.research.length}</b> research</span><span><b>${p.audits.length}</b> audit</span><span><b>${p.strategies.length}</b> strategies</span></div>
        <div class="project-progress"><div class="project-progress-label"><span>Task progress</span><b>${progress}%</b></div><div class="progress-track"><i style="width:${progress}%"></i></div></div>
        <div class="project-card-footer"><span>Open workspace</span><span>${doneTasks} of ${totalTasks} tasks done</span></div>
      </article>`;
    }).join('');
  }

  function renderTasks(project) { V3.renderTaskBoard(project, taskCard); }
  function taskCard(task, completed) {
    const overdue = task.dueDate && !completed && task.dueDate < todayISO();
    const priority = ['low','medium','high'].includes(task.priority) ? task.priority : 'medium';
    return `<article class="task-card ${completed ? 'completed' : ''}" data-task-id="${esc(task.id)}" draggable="true" title="Drag to move between sections">
      <span class="drag-handle" aria-hidden="true" title="Drag task">⠿</span>
      <button class="task-check" data-action="toggle-task" data-id="${esc(task.id)}" aria-label="${completed ? 'Reopen task' : 'Mark task complete'}">${completed ? '✓' : ''}</button>
      <div class="task-main"><div class="task-title-row"><div class="task-title">${esc(task.title)}</div><div class="task-actions"><button class="mini-action" data-action="edit-task" data-id="${esc(task.id)}" title="Edit">✎</button><button class="mini-action delete" data-action="delete-task" data-id="${esc(task.id)}" title="Delete">×</button></div></div>
      ${task.description ? `<div class="task-description">${esc(task.description)}</div>` : ''}
      <div class="task-meta"><span class="priority ${priority}">${priority[0].toUpperCase()+priority.slice(1)} priority</span>${task.dueDate ? `<span class="task-due ${overdue ? 'overdue' : ''}">${overdue ? 'Overdue · ' : 'Due · '}${esc(formatDate(task.dueDate))}</span>` : ''}</div>
      ${V3.taskControls(task,activeProject())}</div></article>`;
  }

  function renderArticles(project) {
    V3.renderArticleBar(); const rows=V3.filteredArticles(project), stages=V3.getArticleStages();
    $('articleBoard').style.gridTemplateColumns=stages.length>3?'repeat('+stages.length+', minmax(220px,1fr))':'';
    $('articleBoard').style.minWidth=stages.length>3?'1550px':'';
    $('articleBoard').innerHTML = stages.map(stage => {
      const articles=rows.filter(a=>state.settings.advancedArticles?V3.articleStage(a)===stage.id:a.status===stage.id);
      return `<section class="article-column stage-${esc(stage.base)}" data-article-drop="${esc(stage.id)}">
        <div class="article-col-head"><div class="article-col-name"><span class="column-dot" style="background:${stage.color}"></span>${esc(stage.label)}</div><span class="article-col-count">${articles.length}</span></div>
        <div class="article-cards">${articles.length?articles.map(articleCard).join(''):'<div class="article-empty">No articles here yet</div>'}</div>
      </section>`;
    }).join('');
  }
  function articleCard(article) {
    const url = safeHttpUrl(article.url);
    return `<article class="article-card" data-article-id="${esc(article.id)}" draggable="true" tabindex="0" role="button" aria-label="Edit ${esc(article.title)}" title="Drag to move between sections">
      <div class="article-card-top"><span class="drag-handle" aria-hidden="true">⠿</span><div class="article-card-title">${esc(article.title)}</div><button class="mini-action" data-action="edit-article" data-id="${esc(article.id)}" title="Edit article">✎</button></div>
      ${article.notes ? `<div class="article-card-note">${esc(article.notes)}</div>` : ''}
      <div class="article-card-foot"><span>${article.updatedAt ? `Updated ${esc(formatDate(article.updatedAt.slice(0,10)))}` : ''}</span>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="article-link">Open URL ↗</a>` : ''}</div>
      ${(article.attachments||[]).map(f=>`<button type="button" class="file-chip" data-v3-action="download" data-rid="${esc(f.id)}">${esc(f.name)}</button>`).join('')}
      ${V3.articleControls(article,activeProject())}
    </article>`;
  }

  function fileExtension(name) {
    const ext = String(name || '').split('.').pop().toLowerCase();
    return ext === name ? 'FILE' : ext.slice(0,6).toUpperCase();
  }
  function renderResearch(project) {
    const query = ($('researchSearch').value || '').trim().toLowerCase();
    const entries = project.research.slice().sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)).filter(r => `${r.title || ''} ${r.url || ''} ${r.notes || ''} ${(r.tags||[]).join(' ')} ${r.category||''} ${r.competitor||''} ${(r.attachments || []).map(a => a.name).join(' ')}`.toLowerCase().includes(query));
    $('researchGrid').innerHTML = entries.map(entry => libraryCard(entry, 'research')).join('');
    const isEmpty = entries.length === 0;
    $('researchEmpty').classList.toggle('hidden', !isEmpty);
    if (isEmpty) {
      $('researchEmptyTitle').textContent = project.research.length ? 'No matching research entries' : 'Your research library is empty';
      $('researchEmptyText').textContent = project.research.length ? 'Try a different search term.' : 'Save your first competitor link, note, or file here.';
    }
  }

  function libraryCard(entry, type) {
    const url = safeHttpUrl(entry.url);
    const files = (entry.attachments || []).map(file => `<button type="button" class="file-chip" data-download-file="${esc(file.id)}" title="Download ${esc(file.name)}"><span class="file-ext">${esc(fileExtension(file.name))}</span><span>${esc(file.name)}</span><b>↓</b></button>`).join('');
    const date = entry.updatedAt ? `Updated ${esc(formatDate(entry.updatedAt.slice(0,10)))}` : 'Saved entry';
    const category = entry.category ? `<span class="library-tag">${esc(entry.category)}</span>` : '';
    return `<article class="research-card library-card ${type}-card">
      <div class="research-card-header"><span class="research-card-icon">${type === 'audit' ? '!' : type === 'strategy' ? '✦' : '⌕'}</span><div class="research-card-heading"><h3>${esc(entry.title)}</h3><small>${date}</small></div><button class="mini-action research-edit" data-action="edit-${type}" data-id="${esc(entry.id)}" title="Edit entry">✎</button></div>
      <div class="library-tags">${category}${entry.severity ? `<span class="severity-tag severity-${esc(entry.severity)}">${esc(entry.severity)} severity</span>` : ''}${entry.status ? `<span class="status-tag status-${esc(entry.status)}">${esc(entry.status.replace('-', ' '))}</span>` : ''}</div>
      ${entry.notes ? `<p class="research-note">${esc(entry.notes)}</p>` : '<p class="research-note muted-note">No notes added.</p>'}
      ${url ? `<a class="research-url" href="${esc(url)}" target="_blank" rel="noopener noreferrer"><span>↗</span>${esc(entry.url)}</a>` : ''}
      ${files ? `<div class="research-files">${files}</div>` : ''}
      <div class="research-card-footer"><span>${(entry.attachments || []).length} ${(entry.attachments || []).length === 1 ? 'file' : 'files'}</span><div class="library-card-actions"><button data-action="edit-${type}" data-id="${esc(entry.id)}" class="text-edit">Edit</button><button data-action="delete-${type}" data-id="${esc(entry.id)}" class="text-delete">Delete</button></div></div>
    ${V3.libControls(entry, type==='audit'?'audits':type==='strategy'?'strategies':'research',activeProject())}</article>`;
  }

  function renderAudits(project) {
    const query = ($('auditSearch').value || '').trim().toLowerCase();
    const filter = $('auditFilter').value || 'all';
    const entries = project.audits.slice().sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)).filter(a => {
      const matches = `${a.title || ''} ${a.url || ''} ${a.notes || ''} ${a.type || ''} ${a.severity || ''} ${(a.attachments || []).map(f => f.name).join(' ')}`.toLowerCase().includes(query);
      return matches && (filter === 'all' || a.status === filter);
    });
    $('auditGrid').innerHTML = entries.map(entry => libraryCard(entry, 'audit')).join('');
    const isEmpty = entries.length === 0;
    $('auditEmpty').classList.toggle('hidden', !isEmpty);
    $('auditEmptyTitle').textContent = project.audits.length ? 'No matching audit issues' : 'No issues recorded yet';
    $('auditEmptyText').textContent = project.audits.length ? 'Try another search or status filter.' : 'Add a bug, error, SEO issue, broken link, or other project problem.';
    $('auditOpenCount').textContent = project.audits.slice().sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)).filter(a => a.status !== 'resolved').length;
    $('auditResolvedCount').textContent = project.audits.slice().sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)).filter(a => a.status === 'resolved').length;
  }

  function renderStrategies(project) {
    const query = ($('strategySearch').value || '').trim().toLowerCase();
    const entries = project.strategies.slice().sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)).filter(st => `${st.title || ''} ${st.url || ''} ${st.notes || ''} ${st.category || ''} ${st.status || ''} ${(st.attachments || []).map(f => f.name).join(' ')}`.toLowerCase().includes(query));
    $('strategyGrid').innerHTML = entries.map(entry => libraryCard(entry, 'strategy')).join('');
    const isEmpty = entries.length === 0;
    $('strategyEmpty').classList.toggle('hidden', !isEmpty);
    $('strategyEmptyTitle').textContent = project.strategies.length ? 'No matching strategies' : 'Your strategy library is empty';
    $('strategyEmptyText').textContent = project.strategies.length ? 'Try a different search term.' : 'Save a plan, decision, idea, or long-term direction for this project.';
  }

  function openModal(mode, id = null) {
    if (busy || !cloud.user) return;
    previousFocus=document.activeElement;
    modalMode = mode;
    editingId = id;
    const project = activeProject();
    let record = null;
    if (id && project) {
      if (mode === 'editProject') record = project;
      else if (mode.includes('Task')) record = project.tasks.find(t => t.id === id);
      else if (mode.includes('Article')) record = project.articles.find(a => a.id === id);
      else if (mode.includes('Research')) record = project.research.find(r => r.id === id);
      else if (mode.includes('Audit')) record = project.audits.find(a => a.id === id);
      else if (mode.includes('Strategy')) record = project.strategies.find(st => st.id === id);
    }
    const fields = $('modalFields');
    let title = '', eyebrow = 'WORKSPACE', submit = 'Save', deleteLabel = 'Delete';

    if (mode === 'project' || mode === 'editProject') {
      title = mode === 'project' ? 'Create a project' : 'Edit project';
      submit = mode === 'project' ? 'Create project' : 'Save changes';
      fields.innerHTML = `<div class="form-field"><label for="fieldName">Project name *</label><input id="fieldName" name="name" maxlength="70" required placeholder="e.g. Yarnzy Website" value="${esc(record?.name || '')}"></div><div class="form-field"><label for="fieldDescription">Description <span class="optional">(optional)</span></label><textarea id="fieldDescription" name="description" maxlength="300" placeholder="What is this project about?">${esc(record?.description || '')}</textarea></div>`;
    } else if (mode === 'task' || mode === 'editTask') {
      title = mode === 'task' ? 'Add a task' : 'Edit task';
      submit = mode === 'task' ? 'Add task' : 'Save changes'; eyebrow = 'TASK MANAGER'; deleteLabel = 'Delete task';
      fields.innerHTML = `<div class="form-field"><label for="fieldTitle">Task name *</label><input id="fieldTitle" name="title" maxlength="140" required placeholder="What needs to be done?" value="${esc(record?.title || '')}"></div><div class="form-field"><label for="fieldTaskDescription">Details <span class="optional">(optional)</span></label><textarea id="fieldTaskDescription" name="description" maxlength="1000" placeholder="Add a short note or instructions...">${esc(record?.description || '')}</textarea></div><div class="form-grid"><div class="form-field"><label for="fieldPriority">Priority</label><select id="fieldPriority" name="priority"><option value="low" ${record?.priority === 'low' ? 'selected' : ''}>Low</option><option value="medium" ${!record || record.priority === 'medium' ? 'selected' : ''}>Medium</option><option value="high" ${record?.priority === 'high' ? 'selected' : ''}>High</option></select></div><div class="form-field"><label for="fieldDueDate">Due date</label><input id="fieldDueDate" type="date" name="dueDate" value="${esc(record?.dueDate || '')}"></div></div><div class="form-field"><label for="fieldTaskStatus">Section</label><select id="fieldTaskStatus" name="done"><option value="false" ${!record?.done ? 'selected' : ''}>To do</option><option value="true" ${record?.done ? 'selected' : ''}>Done</option></select></div>`;
    } else if (mode === 'article' || mode === 'editArticle') {
      title = mode === 'article' ? 'Add an article' : 'Edit article';
      submit = mode === 'article' ? 'Add article' : 'Save changes'; eyebrow = 'ARTICLE WORKFLOW'; deleteLabel = 'Delete article';
      fields.innerHTML = `<div class="form-field"><label for="fieldArticleTitle">Article title / topic *</label><input id="fieldArticleTitle" name="title" maxlength="180" required placeholder="Enter the article topic or title..." value="${esc(record?.title || '')}"></div><div class="form-grid"><div class="form-field"><label for="fieldArticleStatus">Section</label><select id="fieldArticleStatus" name="status">${ARTICLE_STAGES.map(s => `<option value="${s.id}" ${record?.status === s.id || (!record && s.id === 'topic') ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select></div><div class="form-field"><label for="fieldArticleUrl">Article URL <span class="optional">(optional)</span></label><input id="fieldArticleUrl" name="url" type="url" placeholder="https://..." value="${esc(record?.url || '')}"></div></div><div class="form-field"><label for="fieldArticleNotes">Notes <span class="optional">(optional)</span></label><textarea id="fieldArticleNotes" name="notes" maxlength="1600" placeholder="Keywords, outline, image requirements, internal links, or next steps...">${esc(record?.notes || '')}</textarea></div>`;
    } else if (mode === 'research' || mode === 'editResearch') {
      title = mode === 'research' ? 'Add research entry' : 'Edit research entry';
      submit = mode === 'research' ? 'Save entry' : 'Save changes'; eyebrow = 'RESEARCH LIBRARY'; deleteLabel = 'Delete entry';
      const existingFiles = (record?.attachments || []).map(file => `<label class="existing-file"><input type="checkbox" name="keepAttachmentIds" value="${esc(file.id)}" checked><span class="file-ext">${esc(fileExtension(file.name))}</span><span class="existing-file-name">${esc(file.name)}</span><small>${formatBytes(file.size || 0)}</small></label>`).join('');
      fields.innerHTML = `<div class="form-field"><label for="fieldResearchTitle">Title *</label><input id="fieldResearchTitle" name="title" maxlength="180" required placeholder="e.g. Competitor content gaps — December research" value="${esc(record?.title || '')}"></div><div class="form-field"><label for="fieldResearchUrl">URL / Reference link <span class="optional">(optional)</span></label><input id="fieldResearchUrl" name="url" type="url" placeholder="https://competitor.com/article or document link" value="${esc(record?.url || '')}"></div><div class="form-field"><label for="fieldResearchNotes">Text / Note <span class="optional">(optional)</span></label><textarea id="fieldResearchNotes" name="notes" maxlength="12000" class="research-textarea" placeholder="Save snippets, findings, competitor observations, instructions, or ideas...">${esc(record?.notes || '')}</textarea><small class="field-hint">Use this space for notes, research findings, summaries, and useful details.</small></div><div class="form-field"><label for="fieldAttachmentFiles">Attachments</label><label class="upload-zone" for="fieldAttachmentFiles"><span class="upload-symbol">＋</span><span><b>Choose files to attach</b><small>PDF, MD, DOC, DOCX, XLS, XLSX, CSV, images, ZIP, text, and more</small></span></label><input class="file-input" id="fieldAttachmentFiles" name="files" type="file" multiple><div class="selected-files" id="selectedFiles"></div></div>${existingFiles ? `<div class="form-field"><label>Saved attachments <span class="optional">(uncheck to remove)</span></label><div class="existing-files">${existingFiles}</div></div>` : ''}<div class="attachment-notice">Files are stored in your private cloud account. Include them in your backup when exporting your workspace.</div>`;
      setTimeout(() => updateSelectedFiles(), 0);
    } else if (mode === 'audit' || mode === 'editAudit') {
      title = mode === 'audit' ? 'Log an audit issue' : 'Edit audit issue';
      submit = mode === 'audit' ? 'Save issue' : 'Save changes'; eyebrow = 'PROJECT AUDIT'; deleteLabel = 'Delete issue';
      const existingFiles = attachmentChecklist(record?.attachments || []);
      fields.innerHTML = `<div class="form-field"><label for="fieldAuditTitle">Issue / Error title *</label><input id="fieldAuditTitle" name="title" maxlength="180" required placeholder="e.g. Broken internal links on feature pages" value="${esc(record?.title || '')}"></div><div class="form-grid"><div class="form-field"><label for="fieldAuditType">Issue type</label><select id="fieldAuditType" name="type">${['SEO','Technical','Content','Design / UI','Performance','Other'].map(v => `<option ${record?.type === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div><div class="form-field"><label for="fieldAuditSeverity">Severity</label><select id="fieldAuditSeverity" name="severity">${['low','medium','high','critical'].map(v => `<option value="${v}" ${(!record && v === 'medium') || record?.severity === v ? 'selected' : ''}>${v[0].toUpperCase()+v.slice(1)}</option>`).join('')}</select></div></div><div class="form-grid"><div class="form-field"><label for="fieldAuditStatus">Status</label><select id="fieldAuditStatus" name="status">${[['open','Open'],['investigating','Investigating'],['resolved','Resolved']].map(([v,l]) => `<option value="${v}" ${(!record && v === 'open') || record?.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div><div class="form-field"><label for="fieldAuditUrl">Affected URL <span class="optional">(optional)</span></label><input id="fieldAuditUrl" name="url" type="url" placeholder="https://..." value="${esc(record?.url || '')}"></div></div><div class="form-field"><label for="fieldAuditNotes">Issue details / Note <span class="optional">(optional)</span></label><textarea id="fieldAuditNotes" name="notes" maxlength="12000" class="research-textarea" placeholder="Describe the issue, expected result, steps to reproduce, suggested fix, or anything to remember...">${esc(record?.notes || '')}</textarea></div>${attachmentUploadFields(existingFiles)}`;
      setTimeout(() => updateSelectedFiles(), 0);
    } else if (mode === 'strategy' || mode === 'editStrategy') {
      title = mode === 'strategy' ? 'Add a strategy' : 'Edit strategy';
      submit = mode === 'strategy' ? 'Save strategy' : 'Save changes'; eyebrow = 'PROJECT STRATEGY'; deleteLabel = 'Delete strategy';
      const existingFiles = attachmentChecklist(record?.attachments || []);
      fields.innerHTML = `<div class="form-field"><label for="fieldStrategyTitle">Strategy title *</label><input id="fieldStrategyTitle" name="title" maxlength="180" required placeholder="e.g. Build topical authority around crochet tools" value="${esc(record?.title || '')}"></div><div class="form-grid"><div class="form-field"><label for="fieldStrategyCategory">Category</label><select id="fieldStrategyCategory" name="category">${['SEO','Content','Marketing','Product','Development','Operations','Other'].map(v => `<option ${(!record && v === 'Content') || record?.category === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div><div class="form-field"><label for="fieldStrategyStatus">Status</label><select id="fieldStrategyStatus" name="status">${[['idea','Idea'],['planned','Planned'],['in-progress','In Progress'],['implemented','Implemented']].map(([v,l]) => `<option value="${v}" ${(!record && v === 'idea') || record?.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div><div class="form-field"><label for="fieldStrategyUrl">Reference URL <span class="optional">(optional)</span></label><input id="fieldStrategyUrl" name="url" type="url" placeholder="https://..." value="${esc(record?.url || '')}"></div><div class="form-field"><label for="fieldStrategyNotes">Strategy / Plan / Notes <span class="optional">(optional)</span></label><textarea id="fieldStrategyNotes" name="notes" maxlength="20000" class="research-textarea strategy-textarea" placeholder="Write the strategy, goals, reasoning, steps, expected outcome, KPIs, or implementation notes...">${esc(record?.notes || '')}</textarea></div>${attachmentUploadFields(existingFiles)}`;
      setTimeout(() => updateSelectedFiles(), 0);
    }

    fields.insertAdjacentHTML('beforeend',V3.fields(mode,record,project));
    if(mode==='article'||mode==='editArticle')fields.insertAdjacentHTML('beforeend',attachmentUploadFields(attachmentChecklist(record?.attachments||[])));
    if(mode==='task'||mode==='editTask')$('fieldTaskStatus')?.closest('.form-field')?.classList.add('hidden');
    if((mode==='article'||mode==='editArticle')&&state.settings.advancedArticles)$('fieldArticleStatus')?.closest('.form-field')?.classList.add('hidden');
    V3.noteToolbar();
    $('modalEyebrow').textContent = eyebrow;
    $('modalTitle').textContent = title;
    $('modalSubmit').textContent = submit;
    $('modalDelete').textContent = deleteLabel;
    $('modalDelete').classList.toggle('hidden', !['editTask','editArticle','editResearch','editAudit','editStrategy'].includes(mode));
    $('modalBackdrop').classList.remove('hidden');
    setTimeout(() => fields.querySelector('input:not([type="checkbox"]):not([type="file"])')?.focus(), 50);
  }
  function closeModal() {
    $('modalBackdrop').classList.add('hidden');
    $('modalForm').reset();
    $('modalFields').innerHTML = '';
    modalMode = null;
    editingId = null;
    if(previousFocus?.isConnected)previousFocus.focus(); previousFocus=null;
  }
  function attachmentChecklist(files) {
    return (files || []).map(file => `<label class="existing-file"><input type="checkbox" name="keepAttachmentIds" value="${esc(file.id)}" checked><span class="file-ext">${esc(fileExtension(file.name))}</span><span class="existing-file-name">${esc(file.name)}</span><small>${formatBytes(file.size || 0)}</small></label>`).join('');
  }
  function attachmentUploadFields(existingFiles) {
    return `<div class="form-field"><label for="fieldAttachmentFiles">Attachments / Evidence</label><label class="upload-zone" for="fieldAttachmentFiles"><span class="upload-symbol">＋</span><span><b>Choose files to attach</b><small>PDF, MD, DOC, DOCX, XLS, XLSX, CSV, images, ZIP, text, and more</small></span></label><input class="file-input" id="fieldAttachmentFiles" name="files" type="file" multiple><div class="selected-files" id="selectedFiles"></div></div>${existingFiles ? `<div class="form-field"><label>Saved attachments <span class="optional">(uncheck to remove)</span></label><div class="existing-files">${existingFiles}</div></div>` : ''}<div class="attachment-notice">Files are stored in your private cloud account. Include them in your OfficeFlow backup.</div>`;
  }
  function updateSelectedFiles() {
    const input = $('fieldAttachmentFiles');
    const target = $('selectedFiles');
    if (!input || !target) return;
    const files = Array.from(input.files || []);
    target.innerHTML = files.length ? files.map(f => `<span class="selected-file-chip"><span class="file-ext">${esc(fileExtension(f.name))}</span>${esc(f.name)} <small>${formatBytes(f.size)}</small></span>`).join('') : '';
  }

  async function saveEntryAttachments(project, collectionName, isEdit, existingEntry, formData, expected) {
    cloud.assertGeneration(expected);
    const keepIds = formData.getAll('keepAttachmentIds');
    const priorFiles = isEdit ? (existingEntry?.attachments || []) : [];
    const retained = priorFiles.filter(f => keepIds.includes(f.id));
    const removed = priorFiles.filter(f => !keepIds.includes(f.id));
    const pickedFiles = Array.from($('fieldAttachmentFiles')?.files || []);
    if (pickedFiles.some(f => f.size > 50 * 1024 * 1024)) throw new Error('Each attachment must be smaller than 50 MB.');
    const attachments = [...retained];
    const uploaded=[];
    try{for (let i=0;i<pickedFiles.length;i++) {
      const file=pickedFiles[i],id=makeId();
      showToast('Uploading '+(i+1)+' of '+pickedFiles.length+' files…');
      await storeAttachment({ id, name: file.name, type: file.type || 'application/octet-stream', size: file.size, blob: file }, expected);
      uploaded.push(id);attachments.push({ id, name: file.name, type: file.type || 'application/octet-stream', size: file.size });
    }}catch(err){if(expected===cloud.generation&&cloud.user&&uploaded.length)try{await cloud.client.storage.from('officeflow-attachments').remove(uploaded.map(id=>cloud.path(id)))}catch{}throw err;}
    cloud.assertGeneration(expected);
    for (const file of removed) cloud.removeAfterSave(file.id);
    return attachments;
  }

  async function submitModal(event) {
    event.preventDefault();
    if (busy || !cloud.user) return;
    busy = true;
    const expected = cloud.generation;
    $('modalSubmit').disabled = true;
    try {
    const project = activeProject();
    const formData = new FormData(event.currentTarget);
    const value = Object.fromEntries(formData.entries());
    if (modalMode === 'project') {
      const p = { id: makeId(), name: value.name.trim(), description: (value.description || '').trim(), tasks: [], articles: [], research: [], audits: [], strategies: [], createdAt: new Date().toISOString() };
      state.projects.push(V3.normalizeProject(p)); V3.activity('Created project',p.name,p.id); state.activeProjectId = p.id; viewMode = 'project'; activeTab = 'tasks';
      saveState(); closeModal(); render(); showToast('Project created. Let’s get to work!'); return;
    }
    if (modalMode === 'editProject' && project) {
      project.name = value.name.trim(); project.description = (value.description || '').trim();
      saveState(); closeModal(); render(); showToast('Project details updated.'); return;
    }
    if (!project) return;

    if (modalMode === 'task' || modalMode === 'editTask') {
      const isEdit = modalMode === 'editTask';
      const task = isEdit ? project.tasks.find(t => t.id === editingId) : null;
      const extra=V3.parseRecord('tasks',value,task||{});
      const done = extra.done;
      const data = { title: value.title.trim(), description: (value.description || '').trim(), priority: ['low','medium','high'].includes(value.priority) ? value.priority : 'medium', dueDate: value.dueDate || '', done, updatedAt: new Date().toISOString(), ...extra };
      if (!data.title) return;
      if (task) {
        const changedToDone = !task.done && done;
        Object.assign(task, data, { completedAt: done ? (task.completedAt || new Date().toISOString()) : null }); if(changedToDone)V3.recurrence(project,task);
      } else project.tasks.unshift({ id: makeId(), ...data, createdAt: new Date().toISOString(), completedAt: done ? new Date().toISOString() : null });
      V3.activity(isEdit?'Updated task':'Created task',data.title,project.id);saveState(); closeModal(); render(); showToast(isEdit ? 'Task updated · syncing' : 'Task added · syncing'); return;
    }

    if (modalMode === 'article' || modalMode === 'editArticle') {
      const isEdit = modalMode === 'editArticle';
      const article = isEdit ? project.articles.find(a => a.id === editingId) : null;
      const url = (value.url || '').trim();
      if (url && !safeHttpUrl(url)) { showToast('Please enter a valid http or https URL.'); $('fieldArticleUrl').focus(); return; }
      const data = { title: value.title.trim(), status: ARTICLE_STAGES.some(s => s.id === value.status) ? value.status : 'topic', url, notes: (value.notes || '').trim(), updatedAt: new Date().toISOString(), ...V3.parseRecord('articles',value,article||{}) };
      try { data.attachments = await saveEntryAttachments(project,'articles',isEdit,article,formData,expected); } catch(error){showToast(error.message);return;}
      if (!data.title) return;
      if (article) Object.assign(article, data); else project.articles.unshift({ id: makeId(), ...data, createdAt: new Date().toISOString() });
      V3.activity(isEdit?'Updated article':'Created article',data.title,project.id);saveState(); closeModal(); render(); showToast(isEdit ? 'Article updated · syncing' : 'Article added to '+data.status+' · syncing'); return;
    }

    if (modalMode === 'research' || modalMode === 'editResearch' || modalMode === 'audit' || modalMode === 'editAudit' || modalMode === 'strategy' || modalMode === 'editStrategy') {
      const type = modalMode.toLowerCase().includes('research') ? 'research' : modalMode.toLowerCase().includes('audit') ? 'audit' : 'strategy';
      const isEdit = modalMode.startsWith('edit');
      const collectionName = type === 'research' ? 'research' : type === 'audit' ? 'audits' : 'strategies';
      const entry = isEdit ? project[collectionName].find(item => item.id === editingId) : null;
      const url = (value.url || '').trim();
      if (url && !safeHttpUrl(url)) { showToast('Please enter a valid http or https URL.'); $('field' + (type === 'research' ? 'Research' : type === 'audit' ? 'Audit' : 'Strategy') + 'Url').focus(); return; }
      if (!value.title.trim()) return;
      let attachments;
      try {
        attachments = await saveEntryAttachments(project, collectionName, isEdit, entry, formData, expected);
        cloud.assertGeneration(expected);
      } catch (error) {
        console.error(error); showToast(error.message || 'Could not store attachments in your cloud account.'); return;
      }
      const base = { title: value.title.trim(), url, notes: (value.notes || '').trim(), attachments, updatedAt: new Date().toISOString(), ...V3.parseRecord(collectionName,value,entry||{}) };
      let data = base;
      if (type === 'audit') data = { ...base, type: value.type || 'Other', severity: ['low','medium','high','critical'].includes(value.severity) ? value.severity : 'medium', status: ['open','investigating','resolved'].includes(value.status) ? value.status : 'open' };
      if (type === 'strategy') data = { ...base, category: value.category || 'Other', status: ['idea','planned','in-progress','implemented'].includes(value.status) ? value.status : 'idea' };
      if (entry) Object.assign(entry, data);
      else project[collectionName].unshift({ id: makeId(), ...data, createdAt: new Date().toISOString() });
      V3.activity(isEdit?'Updated '+type:'Created '+type,data.title,project.id);saveState(); closeModal(); render();
      const label = type === 'research' ? 'Research entry' : type === 'audit' ? 'Audit issue' : 'Strategy';
      showToast(`${label} ${isEdit ? 'updated locally; syncing' : 'added; syncing'}.`); return;
    }
    } finally { busy = false; $('modalSubmit').disabled = false; }
  }

  function reorderWithin(list,id,targetId){if(!targetId||id===targetId)return;const from=list.findIndex(x=>x.id===id),to=list.findIndex(x=>x.id===targetId);if(from<0||to<0)return;const [item]=list.splice(from,1);list.splice(list.findIndex(x=>x.id===targetId),0,item);}
  function toggleTask(id) {const p=activeProject(),t=p?.tasks.find(t=>t.id===id);if(!t)return;moveTask(id,t.done?'todo':'done');}
  function moveTask(id,destination,targetId) {const p=activeProject(),t=p?.tasks.find(t=>t.id===id);if(!t||!['todo','doing','hold','done'].includes(destination))return;if(destination==='done'&&!t.done&&(t.dependencies||[]).some(i=>p.tasks.some(x=>x.id===i&&!x.done))&&!confirm('This task has unfinished dependencies. Mark it done anyway?'))return;V3.setTaskStage(p,t,destination);reorderWithin(p.tasks,id,targetId);V3.activity('Moved task',t.title,p.id);saveState();render();showToast('Task moved · syncing');}
  function moveArticle(id,destination,targetId) {const p=activeProject(),a=p?.articles.find(a=>a.id===id);if(!a)return;V3.setArticleStage(a,destination);reorderWithin(p.articles,id,targetId);V3.activity('Moved article',a.title,p.id);saveState();render();showToast('Article moved · syncing');}
  function deleteTask(id){const p=activeProject(),t=p?.tasks.find(x=>x.id===id);if(!t)return;V3.softDelete('tasks',t,p);closeModal();render();}
  function deleteArticle(id){const p=activeProject(),a=p?.articles.find(x=>x.id===id);if(!a)return;V3.softDelete('articles',a,p);closeModal();render();}
  function deleteLibraryEntry(collection,id){const p=activeProject(),r=p?.[collection].find(x=>x.id===id);if(!r)return;V3.softDelete(collection,r,p);closeModal();render();}
  function deleteResearch(id){deleteLibraryEntry('research',id)}
  function deleteAudit(id){deleteLibraryEntry('audits',id)}
  function deleteStrategy(id){deleteLibraryEntry('strategies',id)}
  function deleteProject(){const p=activeProject();if(!p)return;if(!confirm('Move "'+p.name+'" and its work to Trash? You can restore it.'))return;V3.softDelete('projects',p,p);state.activeProjectId=null;viewMode='dashboard';activeTab='tasks';closeModal();render();}
  // Legacy IndexedDB is used only when the signed-in owner explicitly imports old local data.
  function openAttachmentDB() {
    if (attachmentDbPromise) return attachmentDbPromise;
    attachmentDbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('IndexedDB is unavailable')); return; }
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not open attachment database'));
    });
    return attachmentDbPromise;
  }
  async function storeAttachment(record,expected=cloud.generation) {
    return cloud.upload(record,expected);
  }
  async function getLegacyAttachment(id) {
    const db = await openAttachmentDB();
    return new Promise((resolve, reject) => {
      const req = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }
  async function getAttachment(id,expected=cloud.generation) {
    cloud.assertGeneration(expected);
    const meta=allFiles(state).find(f=>f.id===id);
    if (!meta) return null;
    const blob = await cloud.download(id,expected);
    return { ...meta, blob };
  }
  async function removeAttachment(id) {
    cloud.removeAfterSave(id);
  }
  async function downloadAttachment(id) {
    try {
      const file = await getAttachment(id);
      if (!file || !file.blob) { showToast('This file is not available in your cloud account. Restore it from a backup.'); return; }
      const url = URL.createObjectURL(file.blob);
      const a = document.createElement('a'); a.href = url; a.download = file.name || 'attachment';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      console.error(error); showToast('Could not open this attachment.');
    }
  }
  function formatBytes(bytes) {
    if (!bytes) return '0 KB';
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }
  function dataUrlToBlob(dataUrl) {
    const [header, data] = String(dataUrl).split(',');
    const mime = (header.match(/data:([^;]+)/) || [,'application/octet-stream'])[1];
    const binary = atob(data || '');
    const bytes = new Uint8Array(binary.length);
    for (let i=0; i<binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  async function exportBackup() {
    const expected=cloud.generation;
    const payload = { ...JSON.parse(JSON.stringify(state)), exportedAt: new Date().toISOString(), app: 'OfficeFlow', attachmentData: [] };
    let fileCount = 0;
    try {
      const seen=new Set();for(const meta of allFiles(payload)){if(seen.has(meta.id))continue;seen.add(meta.id);try{const stored=await getAttachment(meta.id,expected);if(!stored?.blob)throw Error('Missing file');payload.attachmentData.push({id:meta.id,name:meta.name,type:meta.type,size:meta.size,dataUrl:await blobToDataUrl(stored.blob)});fileCount++;}catch(error){(payload.missingAttachments??=[]).push({id:meta.id,name:meta.name});}}
      if(payload.missingAttachments?.length&&!confirm('Some attachments could not be backed up. Download metadata and available files anyway?'))return;
    } catch (error) {
      console.error(error); showToast('Backup could not include every attachment. Check the cloud connection and try again.'); return;
    }
    try { cloud.assertGeneration(expected); } catch (e) { showToast(e.message); return; }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `officeflow-backup-${todayISO()}.json`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Backup downloaded with ${fileCount} file(s)${payload.missingAttachments?.length?' (some files missing)':''}.`);
  }
  function allFiles(workspace) {
    function projectFiles(p){return ['tasks','articles','research','audits','strategies'].flatMap(c=>(p[c]||[]).flatMap(r=>r.attachments||[]));}
    return [...(workspace.projects||[]).flatMap(projectFiles),...(workspace.trash||[]).flatMap(e=>e.collection==='projects'?projectFiles(e.item):e.item?.attachments||[])];
  }
  async function uploadWorkspace(incoming, readFile) {
    if (!cloud.user || busy) return;
    busy = true;
    const expected=cloud.generation;
    try {
      if (!incoming || !Array.isArray(incoming.projects)) throw new Error('Invalid backup format.');
      const normalized=V3.normalizeWorkspace({...incoming,projects:JSON.parse(JSON.stringify(incoming.projects)).map(normaliseProject)});
      const list=normalized.projects.map((p,i)=>(i+1)+'. '+p.name).join('\n');
      const chosen=prompt('Select project numbers separated by commas, or type ALL to import every project. This safely adds copies; current projects are preserved.\n'+list,'ALL');if(chosen===null)return;
      if(chosen.trim().toUpperCase()!=='ALL'){const selected=new Set(chosen.split(',').map(x=>Number(x.trim())));normalized.projects=normalized.projects.filter((p,i)=>selected.has(i+1));normalized.trash=[];}
      if(!normalized.projects.length&&!normalized.trash.length){showToast('No projects selected.');return;}
      if(!confirm('Import '+normalized.projects.length+' project(s) as separate copies? Existing projects remain untouched.'))return;
      const newIds = new Map();
      const missing=[];
      for (const meta of allFiles(normalized)) {
        const originalId = String(meta.id || '');
        if (newIds.has(originalId)) { meta.id = newIds.get(originalId); continue; }
        const blob = await readFile(originalId);
        if (!blob) {missing.push(originalId);continue;}
        const id = makeId();
        await storeAttachment({ id, name: String(meta.name || 'attachment'), type:meta.type||blob.type, size:blob.size, blob },expected);
        newIds.set(originalId,id);
        meta.id=id; meta.size=blob.size;
      }
      cloud.assertGeneration(expected);
      if(missing.length){if(!confirm('This backup is missing '+missing.length+' file(s). Import records and the available attachments only?')){try{await cloud.client.storage.from('officeflow-attachments').remove([...newIds.values()].map(f=>cloud.path(f)))}catch{}return;}const removeMissing=p=>{for(const c of ['tasks','articles','research','audits','strategies'])for(const r of p[c]||[])if(r.attachments)r.attachments=r.attachments.filter(f=>!missing.includes(f.id));};for(const p of normalized.projects)removeMissing(p);for(const e of normalized.trash||[]){if(e.collection==='projects')removeMissing(e.item);else if(e.item?.attachments)e.item.attachments=e.item.attachments.filter(f=>!missing.includes(f.id));}}
      for(const p of normalized.projects){const old=p.id;p.id=makeId();p.name=p.name+' (imported)';for(const e of normalized.trash||[])if(e.projectId===old)e.projectId=p.id;state.projects.push(p);}
      for(const e of normalized.trash||[]){e.id=makeId();if(e.collection==='projects')e.item.id=makeId();state.trash.push(e);}
      viewMode='dashboard'; activeTab='tasks';
      const synced = await saveState(); render();
      showToast(synced ? 'Workspace imported and synced.' : 'Imported locally. Resolve cloud sync before leaving.');
    } catch (error) { console.error(error); showToast(error.message || 'Could not import workspace.'); }
    finally {busy=false;$('importFileInput').value='';}
  }
  async function importBackup(file) {
    if (!file || busy) return;
    try {
      const incoming=JSON.parse(await file.text());
      const records=new Map((Array.isArray(incoming.attachmentData)?incoming.attachmentData:[]).map(x=>[String(x.id),x]));
      await uploadWorkspace(incoming, async id=>{
        const record=records.get(id);
        return record?.dataUrl ? dataUrlToBlob(record.dataUrl) : null;
      });
    }catch(e){showToast('Invalid OfficeFlow backup.');$('importFileInput').value='';}
  }
  async function migrateLegacy() {
    const legacy=loadState();
    if (!legacy.projects.length) {showToast('No previous local projects are present in this browser.');return;}
    await uploadWorkspace(legacy, async id=>(await getLegacyAttachment(id))?.blob||null);
  }

  // Project navigation and dashboard.
  $('projectList').addEventListener('click', event => {
    const button = event.target.closest('[data-project-id]'); if (!button) return;
    openProject(button.dataset.projectId);
  });
  $('projectGrid').addEventListener('click', event => {
    const card = event.target.closest('[data-open-project]'); if (card) openProject(card.dataset.openProject);
  });
  $('projectGrid').addEventListener('keydown', event => {
    const card = event.target.closest('[data-open-project]');
    if (card && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openProject(card.dataset.openProject); }
  });
  $('projectSearch').addEventListener('input', renderProjectCards);
  $('allProjectsBtn').addEventListener('click', goHome);
  $('breadcrumbHome').addEventListener('click', goHome);
  $('newProjectBtn').addEventListener('click', () => openModal('project'));
  $('welcomeCreateBtn').addEventListener('click', () => openModal('project'));
  $('dashboardCreateBtn').addEventListener('click', () => openModal('project'));
  $('editProjectBtn').addEventListener('click', () => openModal('editProject'));


  // Project tabs.
  $('addTaskBtn').addEventListener('click', () => openModal('task'));
  $('addArticleBtn').addEventListener('click', () => openModal('article'));
  $('addResearchBtn').addEventListener('click', () => openModal('research'));
  $('addAuditBtn').addEventListener('click', () => openModal('audit'));
  $('addStrategyBtn').addEventListener('click', () => openModal('strategy'));
  document.querySelectorAll('.workspace-tab').forEach(btn => {btn.addEventListener('click', () => { activeTab = btn.dataset.tab; render(); });btn.addEventListener('keydown', e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const tabs=[...document.querySelectorAll('.workspace-tab')];const i=tabs.indexOf(btn);const n=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:tabs.length-1))%tabs.length;tabs[n].click();tabs[n].focus();})});

  // Task board interactions.
  $('tasksPanel').addEventListener('click', event => {
    const button = event.target.closest('[data-action]'); if (!button) return;
    const { action, id } = button.dataset;
    if (action === 'toggle-task') toggleTask(id);
    if (action === 'edit-task') openModal('editTask', id);
    if (action === 'delete-task') deleteTask(id);
  });
  $('tasksPanel').addEventListener('dragstart', event => {
    const card = event.target.closest('[data-task-id]'); if (!card) return;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', card.dataset.taskId);
    card.classList.add('is-dragging');
  });
  $('tasksPanel').addEventListener('dragend', event => {
    event.target.closest('[data-task-id]')?.classList.remove('is-dragging');
    document.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
  });
  $('tasksPanel').addEventListener('dragover', event => {
    const zone = event.target.closest('[data-task-drop]'); if (!zone) return;
    event.preventDefault(); event.dataTransfer.dropEffect = 'move';
    document.querySelectorAll('.task-column.drag-over').forEach(el => { if (el !== zone) el.classList.remove('drag-over'); });
    zone.classList.add('drag-over');
  });
  $('tasksPanel').addEventListener('dragleave', event => {
    const zone = event.target.closest('[data-task-drop]');
    if (zone && !zone.contains(event.relatedTarget)) zone.classList.remove('drag-over');
  });
  $('tasksPanel').addEventListener('drop', event => {
    const zone = event.target.closest('[data-task-drop]'); if (!zone) return;
    event.preventDefault(); zone.classList.remove('drag-over');
    const id = event.dataTransfer.getData('text/plain'); if (id) moveTask(id, zone.dataset.taskDrop,event.target.closest('[data-task-id]')?.dataset.taskId);
  });

  // Article board interactions.
  $('articleBoard').addEventListener('click', event => {
    const action = event.target.closest('[data-action="edit-article"]');
    if (action) { openModal('editArticle', action.dataset.id); return; }
    const card = event.target.closest('[data-article-id]');
    if (card && !event.target.closest('a,button,select,input,[data-v3-action]')) openModal('editArticle', card.dataset.articleId);
  });
  $('articleBoard').addEventListener('keydown', event => {
    const card = event.target.closest('[data-article-id]');
    if (card && event.target===card && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openModal('editArticle', card.dataset.articleId); }
  });
  $('articleBoard').addEventListener('dragstart', event => {
    const card = event.target.closest('[data-article-id]'); if (!card) return;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', card.dataset.articleId);
    card.classList.add('is-dragging');
  });
  $('articleBoard').addEventListener('dragend', event => {
    event.target.closest('[data-article-id]')?.classList.remove('is-dragging');
    document.querySelectorAll('.article-column.drag-over').forEach(el => el.classList.remove('drag-over'));
  });
  $('articleBoard').addEventListener('dragover', event => {
    const zone = event.target.closest('[data-article-drop]'); if (!zone) return;
    event.preventDefault(); event.dataTransfer.dropEffect = 'move';
    document.querySelectorAll('.article-column.drag-over').forEach(el => { if (el !== zone) el.classList.remove('drag-over'); });
    zone.classList.add('drag-over');
  });
  $('articleBoard').addEventListener('dragleave', event => {
    const zone = event.target.closest('[data-article-drop]');
    if (zone && !zone.contains(event.relatedTarget)) zone.classList.remove('drag-over');
  });
  $('articleBoard').addEventListener('drop', event => {
    const zone = event.target.closest('[data-article-drop]'); if (!zone) return;
    event.preventDefault(); zone.classList.remove('drag-over');
    const id = event.dataTransfer.getData('text/plain'); if (id) moveArticle(id, zone.dataset.articleDrop,event.target.closest('[data-article-id]')?.dataset.articleId);
  });

  // Research library.
  $('researchSearch').addEventListener('input', () => { const p = activeProject(); if (p && activeTab === 'research') renderResearch(p); });
  function handleLibraryClick(event, collectionName, editMode, deleteFn) {
    const file = event.target.closest('[data-download-file]');
    if (file) { downloadAttachment(file.dataset.downloadFile); return; }
    const action = event.target.closest('[data-action]'); if (!action) return;
    if (action.dataset.action === `edit-${collectionName === 'audits' ? 'audit' : collectionName === 'strategies' ? 'strategy' : 'research'}`) openModal(editMode, action.dataset.id);
    if (action.dataset.action === `delete-${collectionName === 'audits' ? 'audit' : collectionName === 'strategies' ? 'strategy' : 'research'}`) deleteFn(action.dataset.id);
  }
  $('researchGrid').addEventListener('click', event => handleLibraryClick(event, 'research', 'editResearch', deleteResearch));
  $('auditGrid').addEventListener('click', event => handleLibraryClick(event, 'audits', 'editAudit', deleteAudit));
  $('strategyGrid').addEventListener('click', event => handleLibraryClick(event, 'strategies', 'editStrategy', deleteStrategy));
  $('auditGrid').addEventListener('change', event => {
    const select = event.target.closest('[data-audit-status]');
    if (!select) return;
    const project = activeProject(); const entry = project?.audits.find(item => item.id === select.dataset.auditStatus);
    if (entry) { entry.status = select.value; entry.updatedAt = new Date().toISOString(); saveState(); renderAudits(project); showToast('Audit status updated.'); }
  });
  $('auditSearch').addEventListener('input', () => { const p = activeProject(); if (p && activeTab === 'audit') renderAudits(p); });
  $('auditFilter').addEventListener('change', () => { const p = activeProject(); if (p && activeTab === 'audit') renderAudits(p); });
  $('strategySearch').addEventListener('input', () => { const p = activeProject(); if (p && activeTab === 'strategy') renderStrategies(p); });

  // Modal, files, and backups.
  $('modalForm').addEventListener('submit', submitModal);
  $('modalFields').addEventListener('change', event => { if (event.target.id === 'fieldAttachmentFiles') updateSelectedFiles(); });
  $('modalClose').addEventListener('click', () => {if(!busy)closeModal();});
  $('modalCancel').addEventListener('click', () => {if(!busy)closeModal();});
  $('modalDelete').addEventListener('click', () => {
    if (!editingId || busy) return;
    if (modalMode === 'editTask') deleteTask(editingId);
    if (modalMode === 'editArticle') deleteArticle(editingId);
    if (modalMode === 'editResearch') deleteResearch(editingId);
    if (modalMode === 'editAudit') deleteAudit(editingId);
    if (modalMode === 'editStrategy') deleteStrategy(editingId);
  });
  $('modalBackdrop').addEventListener('click', event => { if (!busy && event.target === $('modalBackdrop')) closeModal(); });
  document.addEventListener('keydown', event => { if (!$('modalBackdrop').classList.contains('hidden')) V3.trap(event,$('modalBackdrop')); if (!busy && event.key === 'Escape' && !$('modalBackdrop').classList.contains('hidden')) closeModal(); });
  $('exportBtn').addEventListener('click', exportBackup);
  $('topExportBtn').addEventListener('click', exportBackup);
  $('importBtn').addEventListener('click', () => $('importFileInput').click());
  $('importFileInput').addEventListener('change', event => importBackup(event.target.files?.[0]));
  $('openSidebar').addEventListener('click', () => $('sidebar').classList.add('open'));
  $('closeSidebar').addEventListener('click', () => $('sidebar').classList.remove('open'));

  $('migrateLocalBtn').addEventListener('click', migrateLegacy);
  V3.init({getState:()=>state,getProject:activeProject,getView:()=>viewMode,setView:v=>{viewMode=v;render();},setTab:t=>{activeTab=t;render();},openProject,openModal,render,save:saveState,toast:showToast,download:downloadAttachment,getAttachment,deleteProject,exportBackup,cloud});
  cloud.start({
    onWorkspace: workspace => {
      const current=state.activeProjectId;
      state = V3.normalizeWorkspace({...workspace,projects:(Array.isArray(workspace?.projects)?workspace.projects:[]).map(normaliseProject)});
      if(current&&state.projects.some(p=>p.id===current)) state.activeProjectId=current;
      else if(viewMode==='project') {viewMode='dashboard';activeTab='tasks';}
      closeModal(); render(); V3.onWorkspace();
      $('migrateLocalBtn').classList.toggle('hidden', !loadState().projects.length);
    },
    onLock: () => {
      state=blankState(); viewMode='dashboard'; activeTab='tasks'; closeModal(); V3.onLock();
      // Clear all rendered user data, including hidden project panels.
      render();
      for (const id of ['projectGrid','todoList','doneList','articleBoard','researchGrid','auditGrid','strategyGrid']) {
        const element=$(id); if(element)element.textContent='';
      }
      for(const e of ['v3Page','v3DashboardExtra','v3TaskList','v3ProjectOverview','v3ProjectFiles'])if($(e))$(e).textContent='';
      $('projectTitle').textContent='';$('projectDescription').textContent='';
      $('projectSearch').value='';$('researchSearch').value='';$('auditSearch').value='';$('strategySearch').value='';
    },
    isBusy: () => busy || !!modalMode,
    onStatus: () => {}
  });
})();
