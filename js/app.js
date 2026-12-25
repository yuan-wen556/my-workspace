// ==========================================
// 个人工作台 - 本地优先 + Supabase 云端同步
// ==========================================
const config = {
    url: 'https://gyoihcuibxteaqykdgac.supabase.co',
    key: 'sb_publishable_m1btiSkHRZm0QhbagN0cRg_qPHNy6eQ'
};

let client = null;
try {
    if (window.supabase && config.url && config.key) {
        client = window.supabase.createClient(config.url, config.key);
    }
} catch (e) {
    console.error('Supabase 初始化失败:', e);
}

// 云端是否可用（表是否存在）
let cloudReady = false;

// ---------- 本地存储层（离线兜底 / 本地开发阶段） ----------
const LocalStore = {
    key(table) { return 'workspace_' + table; },
    all(table) {
        try { return JSON.parse(localStorage.getItem(this.key(table)) || '[]'); }
        catch (e) { return []; }
    },
    save(table, arr) { localStorage.setItem(this.key(table), JSON.stringify(arr)); },
    insert(table, row) {
        const arr = this.all(table);
        const item = {
            id: (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2)),
            created_at: new Date().toISOString(),
            ...row
        };
        arr.unshift(item);
        this.save(table, arr);
        return item;
    },
    update(table, id, patch) {
        const arr = this.all(table);
        const i = arr.findIndex(x => x.id === id);
        if (i >= 0) { arr[i] = { ...arr[i], ...patch }; this.save(table, arr); return arr[i]; }
        return null;
    },
    remove(table, id) {
        this.save(table, this.all(table).filter(x => x.id !== id));
    }
};

// ---------- 统一数据层：云端优先，失败自动走本地 ----------
const DB = {
    async list(table) {
        if (cloudReady && client) {
            try {
                const { data, error } = await client.from(table).select('*').order('created_at', { ascending: false });
                if (!error) return data || [];
                console.warn(`[DB] 云端读取 ${table} 失败，使用本地数据:`, error.message);
            } catch (e) { console.warn('[DB] 云端异常，使用本地数据:', e); }
        }
        return LocalStore.all(table);
    },
    async insert(table, row) {
        if (cloudReady && client) {
            try {
                const { data, error } = await client.from(table).insert([row]).select();
                if (!error && data && data.length) return data[0];
                console.warn(`[DB] 云端写入 ${table} 失败，写入本地:`, error && error.message);
            } catch (e) { console.warn('[DB] 云端异常，写入本地:', e); }
        }
        return LocalStore.insert(table, row);
    },
    async update(table, id, patch) {
        if (cloudReady && client) {
            try {
                const { error } = await client.from(table).update(patch).eq('id', id);
                if (!error) return true;
                console.warn('[DB] 云端更新失败，更新本地:', error.message);
            } catch (e) { console.warn(e); }
        }
        LocalStore.update(table, id, patch);
        return true;
    },
    async remove(table, id) {
        if (cloudReady && client) {
            try {
                const { error } = await client.from(table).delete().eq('id', id);
                if (!error) return true;
                console.warn('[DB] 云端删除失败，删除本地:', error.message);
            } catch (e) { console.warn(e); }
        }
        LocalStore.remove(table, id);
        return true;
    }
};

const App = {
    // ==========================================
    // 0. 启动锁屏逻辑 (动物图标序列版)
    // ==========================================
    initLock() {
        const lockScreen = document.getElementById('lock-screen');
        const btns = document.querySelectorAll('.dot-btn');
        const lockTitle = document.getElementById('lock-title');
        const lockHint = document.getElementById('lock-hint');
        const displayDots = document.getElementById('lock-dots-display').children;
        const resetBtn = document.getElementById('lock-reset-btn');

        let inputSequence = [];
        let savedPattern = localStorage.getItem('app_lock_pattern'); // 存储的是逗号分隔的ID，如 "dog,cat"
        // 兼容旧的 4 位密码：长度不符时清空，重新设置 2 位密码
        if (savedPattern && savedPattern.split(',').length !== 2) {
            localStorage.removeItem('app_lock_pattern');
            savedPattern = null;
        }
        let setupStage = 0; // 0: 第1次, 1: 第2次, 2: 第3次确认
        let firstInput = '';
        const maxLen = 2; // 设定密码长度为2位动物图标

        if (!savedPattern) {
            lockScreen.classList.remove('hidden');
            lockTitle.textContent = '设置安全序列';
            lockHint.textContent = '请依次选择 2 个动物图标 (第 1 次)';
        } else {
            lockScreen.classList.remove('hidden');
        }

        const updateDots = () => {
            for (let i = 0; i < displayDots.length; i++) {
                if (i < inputSequence.length) displayDots[i].classList.add('filled');
                else displayDots[i].classList.remove('filled');
            }
        };

        const clearInput = (isWrong = false) => {
            inputSequence = [];
            updateDots();
            if (isWrong) {
                btns.forEach(b => b.classList.add('wrong'));
                setTimeout(() => btns.forEach(b => b.classList.remove('wrong')), 400);
            }
        };

        resetBtn.addEventListener('click', () => clearInput());

        btns.forEach(btn => {
            btn.addEventListener('click', () => {
                if (inputSequence.length >= maxLen) return;
                
                const id = btn.dataset.id;
                inputSequence.push(id);
                updateDots();

                // 播放一个微小的点击效果
                btn.classList.add('active');
                setTimeout(() => btn.classList.remove('active'), 100);

                if (inputSequence.length === maxLen) {
                    const currentStr = inputSequence.join(',');
                    
                    if (!savedPattern) {
                        // 设置模式
                        if (setupStage === 0) {
                            firstInput = currentStr;
                            setupStage = 1;
                            lockHint.textContent = '请再次选择以确认 (第 2 次)';
                            clearInput();
                        } else if (setupStage === 1) {
                            if (currentStr === firstInput) {
                                setupStage = 2;
                                lockHint.textContent = '最后一次选择确认 (第 3 次)';
                                clearInput();
                            } else {
                                setupStage = 0;
                                lockHint.textContent = '序列不一致，请重新开始 (第 1 次)';
                                clearInput(true);
                            }
                        } else {
                            if (currentStr === firstInput) {
                                localStorage.setItem('app_lock_pattern', currentStr);
                                lockHint.textContent = '设置成功！';
                                btns.forEach(b => b.classList.add('right'));
                                setTimeout(() => lockScreen.classList.add('hidden'), 600);
                            } else {
                                setupStage = 0;
                                lockHint.textContent = '序列不一致，请重新开始 (第 1 次)';
                                clearInput(true);
                            }
                        }
                    } else {
                        // 解锁模式
                        if (currentStr === savedPattern) {
                            btns.forEach(b => b.classList.add('right'));
                            setTimeout(() => {
                                lockScreen.classList.add('hidden');
                                btns.forEach(b => b.classList.remove('right'));
                                clearInput();
                            }, 400);
                        } else {
                            lockHint.textContent = '序列错误，请重试';
                            clearInput(true);
                        }
                    }
                }
            });
        });
    },

    async init() {
        this.initLock(); // 优先启动锁屏
        this.updateTimeSystem();
        setInterval(() => this.updateTimeSystem(), 60000);

        // 初始化页面历史栈（支持手机返回键逐级后退）
        try { history.replaceState({ view: 'home', depth: 0 }, ''); } catch (e) {}
        window.addEventListener('popstate', (e) => this.onHistoryPop(e));

        // 绑定主页卡片导航
        document.querySelectorAll('.module-card').forEach(card => {
            card.addEventListener('click', () => {
                const moduleName = card.getAttribute('data-module');
                if (moduleName) this.navigate(moduleName);
            });
        });

        const backBtn = document.getElementById('back-home-btn');
        if (backBtn) backBtn.addEventListener('click', () => this.goHome());

        // 探测云端数据表是否可用
        await this.checkCloud();
    },

    pushHistory(state) {
        const stateDepth = (history.state && typeof history.state.depth === 'number') ? history.state.depth : 0;
        try { history.pushState({ ...state, depth: stateDepth + 1 }, ''); } catch (e) {}
    },

    async onHistoryPop(event) {
        const state = event.state || { view: 'home', depth: 0 };
        // 从记事编辑页按系统返回/手势返回时，先落盘未保存内容
        if (this.flushNoteSave && state.view !== 'noteEditor') {
            const flush = this.flushNoteSave;
            this.flushNoteSave = null;
            try { await flush(); } catch (e) {}
        }
        if (!state.view || state.view === 'home') {
            this.showHome();
            return;
        }
        if (state.view === 'module') {
            this.renderModuleView(state.module);
            return;
        }
        if (state.view === 'contact') {
            this.renderModuleView('contacts');
            const contact = this.contactsData.find(c => c.id === state.contactId);
            if (contact) {
                this.openContactDetail(contact, true);
            } else {
                this.openContactById(state.contactId);
            }
            return;
        }
        if (state.view === 'noteEditor') {
            this.renderModuleView('note');
            if (state.noteId) this.openNoteById(state.noteId);
            return;
        }
        this.showHome();
    },

    async checkCloud() {
        const statusEl = document.getElementById('sync-status');
        if (!client) {
            cloudReady = false;
            if (statusEl) statusEl.innerHTML = `<span class="w-2 h-2 rounded-full bg-amber-400 mr-1.5"></span> 本地模式`;
            return;
        }
        try {
            const { error } = await client.from('todos').select('id').limit(1);
            if (error) {
                cloudReady = false;
                console.warn('云端数据表不可用，已切换本地模式:', error.message);
                if (statusEl) statusEl.innerHTML = `<span class="w-2 h-2 rounded-full bg-amber-400 mr-1.5"></span> 本地模式（云端未建表）`;
            } else {
                cloudReady = true;
                if (statusEl) statusEl.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse mr-1.5"></span> 云端已连接`;
            }
        } catch (e) {
            cloudReady = false;
            if (statusEl) statusEl.innerHTML = `<span class="w-2 h-2 rounded-full bg-amber-400 mr-1.5"></span> 本地模式`;
        }
    },

    // 全局时间系统
    updateTimeSystem() {
        const now = new Date();
        const hours = now.getHours();

        let greeting = '你好';
        if (hours >= 5 && hours < 12) greeting = '早上好';
        else if (hours >= 12 && hours < 14) greeting = '中午好';
        else if (hours >= 14 && hours < 19) greeting = '下午好';
        else greeting = '晚上好';

        const greetingEl = document.getElementById('time-greeting');
        if (greetingEl) greetingEl.textContent = greeting;

        const dateEl = document.getElementById('current-date');
        if (dateEl) {
            const options = { month: 'long', day: 'numeric', weekday: 'short' };
            dateEl.textContent = now.toLocaleDateString('zh-CN', options);
        }
    },

    navigate(moduleName) {
        this.pushHistory({ view: 'module', module: moduleName });
        this.renderModuleView(moduleName);
    },

    renderModuleView(moduleName) {
        const homeEl = document.getElementById('home');
        const viewEl = document.getElementById('app-view');
        if (homeEl) homeEl.classList.add('hidden');
        if (viewEl) viewEl.classList.remove('hidden');

        const titleEl = document.getElementById('app-title');
        const contentEl = document.getElementById('module-content');

        switch (moduleName) {
            case 'todo':
                if (titleEl) titleEl.textContent = '代办事项';
                this.renderTodoModule(contentEl);
                break;
            case 'note':
                if (titleEl) titleEl.textContent = '灵感记事';
                this.renderNoteModule(contentEl);
                break;
            case 'expense':
                if (titleEl) titleEl.textContent = '随手记账';
                this.renderExpenseModule(contentEl);
                break;
            case 'cloud':
                if (titleEl) titleEl.textContent = '云端管理';
                this.renderCloudModule(contentEl);
                break;
            case 'contacts':
                if (titleEl) titleEl.textContent = '客户通讯录';
                this.renderContactsModule(contentEl);
                break;
            default:
                if (titleEl) titleEl.textContent = '工作台';
                if (contentEl) contentEl.innerHTML = '<p class="text-slate-300">模块开发中...</p>';
        }
    },

    goHome() {
        const depth = (history.state && typeof history.state.depth === 'number') ? history.state.depth : 0;
        if (depth > 0) {
            try { history.go(-depth); return; } catch (e) {}
        }
        this.showHome();
    },

    showHome() {
        const homeEl = document.getElementById('home');
        const viewEl = document.getElementById('app-view');
        if (homeEl) homeEl.classList.remove('hidden');
        if (viewEl) viewEl.classList.add('hidden');
    },

    // ==========================================
    // 1. 代办事项 (Todo)
    // ==========================================
    todoFilter: 'all',
    allTodosData: [],

    formatDueLabel(dueDate) {
        if (!dueDate) return '';
        const today = new Date();
        const fmt = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const todayStr = fmt(today);
        const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
        const tomorrowStr = fmt(tomorrow);
        if (dueDate === todayStr) return '今天';
        if (dueDate === tomorrowStr) return '明天';
        if (dueDate < todayStr) return '已过期 ' + dueDate;
        return dueDate;
    },

    renderTodoModule(container) {
        if (!container) return;
        container.innerHTML = `
            <div class="space-y-4">
                <!-- 快捷添加表单 -->
                <div class="bg-slate-800/60 border border-slate-700/60 rounded-2xl p-3.5 space-y-3 shadow-lg">
                    <input type="text" id="todo-input" placeholder="添加新代办，例如：明天下午开会..." class="app-input !bg-slate-900/60">
                    <div class="flex items-center justify-between gap-2 flex-wrap">
                        <div class="flex items-center space-x-2">
                            <select id="todo-priority" class="bg-slate-900/80 text-slate-200 text-xs border border-slate-700 rounded-lg px-2.5 py-1.5 outline-none">
                                <option value="normal">🟢 普通</option>
                                <option value="important">🟡 重要</option>
                                <option value="urgent">🔴 紧急</option>
                            </select>
                            <input type="date" id="todo-duedate" class="bg-slate-900/80 text-slate-200 text-xs border border-slate-700 rounded-lg px-2.5 py-1.5 outline-none">
                        </div>
                        <button id="add-todo-btn" class="btn-primary !w-auto px-4 !py-2 text-xs cursor-pointer">添加任务</button>
                    </div>
                </div>

                <!-- 进度摘要 -->
                <div id="todo-stats" class="bg-gradient-to-r from-blue-600/20 to-cyan-600/20 border border-blue-500/30 rounded-xl p-3 flex items-center justify-between text-xs text-blue-200">
                    <span id="todo-stats-text">计算进度中...</span>
                    <span id="todo-time-badge" class="font-mono bg-blue-500/20 px-2 py-0.5 rounded text-blue-300"></span>
                </div>

                <!-- 过滤 Tab -->
                <div class="flex space-x-1 bg-slate-900/50 p-1 rounded-xl border border-slate-800 text-xs">
                    <button class="todo-filter-btn flex-1 py-1.5 rounded-lg font-medium transition-all text-slate-300" data-filter="all">全部</button>
                    <button class="todo-filter-btn flex-1 py-1.5 rounded-lg font-medium transition-all text-slate-300" data-filter="today">今天</button>
                    <button class="todo-filter-btn flex-1 py-1.5 rounded-lg font-medium transition-all text-slate-300" data-filter="active">未完成</button>
                    <button class="todo-filter-btn flex-1 py-1.5 rounded-lg font-medium transition-all text-slate-300" data-filter="completed">已完成</button>
                </div>

                <!-- 任务列表 -->
                <div id="todo-list" class="space-y-2.5 pb-4">
                    <div class="text-center py-8 text-slate-400 text-sm">正在加载代办任务...</div>
                </div>
            </div>
        `;

        const dateInput = document.getElementById('todo-duedate');
        if (dateInput) dateInput.value = '';

        const addTodoBtn = document.getElementById('add-todo-btn');
        if (addTodoBtn) addTodoBtn.addEventListener('click', () => this.addTodo());

        document.querySelectorAll('.todo-filter-btn').forEach(btn => {
            btn.addEventListener('click', () => this.setTodoFilter(btn.getAttribute('data-filter')));
        });

        this.setTodoFilter('all');
        this.loadTodos();
    },

    setTodoFilter(filter) {
        this.todoFilter = filter;
        document.querySelectorAll('.todo-filter-btn').forEach(btn => {
            const f = btn.getAttribute('data-filter');
            if (f === filter) {
                btn.classList.add('bg-blue-600', 'text-white', 'shadow');
                btn.classList.remove('text-slate-300');
            } else {
                btn.classList.remove('bg-blue-600', 'text-white', 'shadow');
                btn.classList.add('text-slate-300');
            }
        });
        this.renderTodoListData();
    },

    async loadTodos() {
        const listEl = document.getElementById('todo-list');
        if (!listEl) return;
        try {
            this.allTodosData = await DB.list('todos');
            this.renderTodoListData();
        } catch (err) {
            listEl.innerHTML = `<div class="text-center py-6 text-red-400 text-sm">加载失败: ${err.message}</div>`;
        }
    },

    renderTodoListData() {
        const listEl = document.getElementById('todo-list');
        if (!listEl) return;
        const statsTextEl = document.getElementById('todo-stats-text');
        const timeBadgeEl = document.getElementById('todo-time-badge');

        if (timeBadgeEl) {
            timeBadgeEl.textContent = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
        }

        const total = this.allTodosData.length;
        const completedCount = this.allTodosData.filter(i => i.completed).length;
        if (statsTextEl) {
            statsTextEl.innerHTML = `已完成 <b>${completedCount}</b> / 总计 <b>${total}</b> 项任务`;
        }

        const now = new Date();
        const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

        let filtered = this.allTodosData;
        if (this.todoFilter === 'today') filtered = this.allTodosData.filter(i => i.due_date === todayStr);
        else if (this.todoFilter === 'active') filtered = this.allTodosData.filter(i => !i.completed);
        else if (this.todoFilter === 'completed') filtered = this.allTodosData.filter(i => i.completed);

        if (filtered.length === 0) {
            listEl.innerHTML = `
                <div class="text-center py-12 bg-slate-800/30 rounded-2xl border border-slate-800">
                    <div class="text-3xl mb-2">🎉</div>
                    <div class="text-slate-400 text-sm">当前分类下没有代办任务</div>
                </div>
            `;
            return;
        }

        listEl.innerHTML = filtered.map(item => {
            const priorityColors = {
                urgent: 'border-l-4 border-l-red-500',
                important: 'border-l-4 border-l-amber-500',
                normal: 'border-l-4 border-l-blue-500'
            };
            const priorityClass = priorityColors[item.priority] || priorityColors.normal;
            const timeLabel = this.formatDueLabel(item.due_date);
            const created = item.created_at ? new Date(item.created_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '';

            return `
                <div class="flex items-center justify-between p-3.5 rounded-xl bg-slate-800/60 border border-slate-700/50 ${priorityClass} shadow-sm transition-all hover:bg-slate-800">
                    <div class="flex items-center space-x-3 flex-1 min-w-0 pr-2">
                        <input type="checkbox" ${item.completed ? 'checked' : ''} data-id="${item.id}" data-completed="${!item.completed}" class="todo-toggle-cb w-4 h-4 rounded text-blue-600 focus:ring-blue-500 bg-slate-900 border-slate-700 cursor-pointer">
                        <div class="flex-1 min-w-0">
                            <div class="text-sm ${item.completed ? 'line-through text-slate-500' : 'text-white'} truncate">${escapeHtml(item.title)}</div>
                            <div class="flex items-center space-x-2 mt-1">
                                ${timeLabel ? `<span class="text-[10px] bg-slate-900/80 text-blue-300 px-1.5 py-0.5 rounded border border-slate-700/50">📅 ${timeLabel}</span>` : ''}
                                <span class="text-[10px] text-slate-500">${created}</span>
                            </div>
                        </div>
                    </div>
                    <button data-id="${item.id}" class="todo-del-btn text-slate-500 hover:text-red-400 text-xs p-1.5 rounded-lg hover:bg-slate-700/50 transition-colors" title="删除">🗑️</button>
                </div>
            `;
        }).join('');

        listEl.querySelectorAll('.todo-toggle-cb').forEach(cb => {
            cb.addEventListener('change', () => {
                this.toggleTodo(cb.getAttribute('data-id'), cb.getAttribute('data-completed') === 'true');
            });
        });
        listEl.querySelectorAll('.todo-del-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.deleteTodo(btn.getAttribute('data-id'));
            });
        });
    },

    async addTodo() {
        const input = document.getElementById('todo-input');
        const priorityEl = document.getElementById('todo-priority');
        const duedateEl = document.getElementById('todo-duedate');

        const title = input ? input.value.trim() : '';
        const priority = priorityEl ? priorityEl.value : 'normal';
        const due_date = duedateEl && duedateEl.value ? duedateEl.value : null;

        if (!title) {
            alert('请输入代办事项内容');
            return;
        }
        try {
            await DB.insert('todos', { title, completed: false, priority, due_date });
            if (input) input.value = '';
            if (duedateEl) duedateEl.value = '';
            await this.loadTodos();
        } catch (err) {
            console.error('Add todo error:', err);
            alert('添加失败: ' + (err.message || JSON.stringify(err)));
        }
    },

    async toggleTodo(id, completed) {
        try {
            await DB.update('todos', id, { completed });
            await this.loadTodos();
        } catch (err) {
            console.error(err);
        }
    },

    async deleteTodo(id) {
        try {
            await DB.remove('todos', id);
            await this.loadTodos();
        } catch (err) {
            console.error(err);
        }
    },

    // ==========================================
    // 2. 灵感记事 (Note) —— 像记事本一样：列表 + 全屏编辑页
    // ==========================================
    noteSaveTimer: null,
    noteSaving: null,
    currentNoteId: null,
    noteDirty: false,

    renderNoteModule(container) {
        if (!container) return;
        this.noteContainer = container;
        this.currentNoteId = null;
        container.innerHTML = `
            <div class="space-y-4">
                <!-- 新建按钮 -->
                <button id="new-note-btn" class="btn-primary cursor-pointer flex items-center justify-center gap-2">
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"></path></svg>
                    新建记事
                </button>

                <div class="flex justify-between items-center text-xs text-slate-400 px-1">
                    <span id="note-count-label">全部笔记</span>
                    <span id="note-time-badge" class="font-mono"></span>
                </div>

                <div id="note-list" class="space-y-3 pb-4">
                    <div class="text-center py-8 text-slate-400 text-sm">正在加载记事...</div>
                </div>
            </div>
        `;
        const newBtn = document.getElementById('new-note-btn');
        if (newBtn) newBtn.addEventListener('click', () => this.openNoteEditor(null));

        const timeBadge = document.getElementById('note-time-badge');
        if (timeBadge) timeBadge.textContent = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
        this.loadNotes();
    },

    async loadNotes() {
        const listEl = document.getElementById('note-list');
        if (!listEl) return;
        try {
            const data = await DB.list('notes');
            const countLabel = document.getElementById('note-count-label');
            if (countLabel) countLabel.textContent = `全部笔记（${data.length}）`;

            if (!data || data.length === 0) {
                listEl.innerHTML = `
                    <div class="text-center py-12 bg-slate-800/30 rounded-2xl border border-slate-800">
                        <div class="text-3xl mb-2">📒</div>
                        <div class="text-slate-400 text-sm">还没有记事，点击上方「新建记事」开始记录</div>
                    </div>
                `;
                return;
            }
            listEl.innerHTML = data.map(item => {
                const preview = (item.content || '').replace(/\s+/g, ' ').trim();
                const dateStr = item.created_at
                    ? new Date(item.created_at).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
                    : '';
                return `
                    <div class="note-card p-4 rounded-2xl bg-slate-800/60 border border-slate-700/50 space-y-2 shadow-sm cursor-pointer transition-all hover:bg-slate-800/90" data-id="${item.id}">
                        <div class="flex justify-between items-start gap-2">
                            <h4 class="font-semibold text-white text-sm truncate">${escapeHtml(item.title || '无标题记事')}</h4>
                            <button data-id="${item.id}" class="note-del-btn text-slate-500 hover:text-red-400 text-xs shrink-0" title="删除">🗑️</button>
                        </div>
                        <p class="text-xs text-slate-300 leading-relaxed line-clamp-2 whitespace-pre-wrap">${escapeHtml(preview || '（空白记事）')}</p>
                        <div class="text-[10px] text-slate-500 pt-1.5 border-t border-slate-700/30 flex justify-between">
                            <span>${dateStr}</span>
                            <span class="text-blue-300/70">点击编辑 ›</span>
                        </div>
                    </div>
                `;
            }).join('');

            // 点击卡片进入全屏记事本编辑页
            listEl.querySelectorAll('.note-card').forEach(card => {
                card.addEventListener('click', (e) => {
                    if (e.target.closest('.note-del-btn')) return;
                    const id = card.getAttribute('data-id');
                    const note = data.find(n => n.id === id);
                    if (note) this.openNoteEditor(note);
                });
            });
            listEl.querySelectorAll('.note-del-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    const id = btn.getAttribute('data-id');
                    if (confirm('确定删除这篇记事吗？')) {
                        await DB.remove('notes', id);
                        this.loadNotes();
                    }
                });
            });
        } catch (err) {
            listEl.innerHTML = `<div class="text-center py-6 text-red-400 text-sm">加载失败: ${err.message}</div>`;
        }
    },

    // 全屏记事本编辑页
    openNoteEditor(note, skipHistory = false) {
        const container = this.noteContainer || document.getElementById('module-content');
        if (!container) return;
        if (!skipHistory) this.pushHistory({ view: 'noteEditor', noteId: note ? note.id : null });
        this.currentNoteId = note ? note.id : null;
        this.noteDirty = false;

        const titleVal = note ? (note.title || '') : '';
        const contentVal = note ? (note.content || '') : '';
        const createdAt = note && note.created_at
            ? new Date(note.created_at).toLocaleString('zh-CN', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
            : '';

        container.innerHTML = `
            <div class="flex flex-col" style="min-height: calc(100vh - 140px);">
                <!-- 记事本顶部工具栏 -->
                <div class="flex items-center justify-between pb-3 mb-3 border-b border-slate-700/50">
                    <button id="note-back-btn" class="flex items-center text-sm text-blue-200 hover:text-white transition-colors cursor-pointer">
                        <svg class="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"></path></svg>
                        记事列表
                    </button>
                    <span id="note-save-status" class="text-[11px] text-slate-400">${createdAt ? '创建于 ' + createdAt : '新记事'}</span>
                    <button id="note-delete-btn" class="text-slate-500 hover:text-red-400 text-xs cursor-pointer ${note ? '' : 'hidden'}" title="删除">🗑️</button>
                </div>

                <!-- 标题 -->
                <input type="text" id="note-title" value="${escapeAttr(titleVal)}" placeholder="标题" class="w-full bg-transparent text-white text-xl font-bold outline-none placeholder:text-slate-500 pb-2">

                <!-- 内容 -->
                <textarea id="note-content-input" placeholder="开始记录..." class="flex-1 w-full bg-transparent text-slate-200 text-[15px] leading-7 outline-none resize-none placeholder:text-slate-500 pt-1" style="min-height: 45vh;">${escapeHtml(contentVal)}</textarea>

                <!-- 底部工具条 -->
                <div class="flex items-center justify-between pt-3 mt-2 border-t border-slate-700/50">
                    <span id="note-char-count" class="text-[11px] text-slate-500">${contentVal.length} 字</span>
                    <span id="note-saved-tip" class="text-[11px] text-emerald-400/80">自动保存</span>
                </div>
            </div>
        `;

        const titleEl = document.getElementById('note-title');
        const contentEl = document.getElementById('note-content-input');
        const statusEl = document.getElementById('note-save-status');
        const tipEl = document.getElementById('note-saved-tip');
        const charEl = document.getElementById('note-char-count');

        const updateChar = () => { if (charEl) charEl.textContent = `${contentEl.value.length} 字`; };

        const saveNow = async (silent = true) => {
            // 如果上一次保存还在进行中，先等它完成，避免新建时重复插入
            if (this.noteSaving) {
                try { await this.noteSaving; } catch (e) {}
            }
            const title = titleEl.value.trim();
            const content = contentEl.value;
            if (!this.currentNoteId && !title && !content.trim()) return true;
            if (!this.noteDirty && this.currentNoteId) return true;
            if (tipEl) { tipEl.textContent = '保存中...'; tipEl.className = 'text-[11px] text-amber-300'; }

            this.noteSaving = (async () => {
                try {
                    if (this.currentNoteId) {
                        await DB.update('notes', this.currentNoteId, { title, content });
                    } else {
                        const created = await DB.insert('notes', { title: title || '无标题记事', content });
                        this.currentNoteId = created.id;
                        const delBtn = document.getElementById('note-delete-btn');
                        if (delBtn) delBtn.classList.remove('hidden');
                    }
                    this.noteDirty = false;
                    if (tipEl) { tipEl.textContent = '已保存 ✓'; tipEl.className = 'text-[11px] text-emerald-400'; }
                    const now = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
                    if (statusEl) statusEl.textContent = `已保存 ${now}`;
                    return true;
                } catch (err) {
                    console.error('Save note error:', err);
                    if (tipEl) { tipEl.textContent = '保存失败'; tipEl.className = 'text-[11px] text-red-400'; }
                    if (!silent) alert('保存失败: ' + err.message);
                    return false;
                }
            })();
            const ok = await this.noteSaving;
            this.noteSaving = null;
            return ok;
        };

        const scheduleSave = () => {
            this.noteDirty = true;
            if (tipEl) { tipEl.textContent = '编辑中...'; tipEl.className = 'text-[11px] text-slate-400'; }
            clearTimeout(this.noteSaveTimer);
            this.noteSaveTimer = setTimeout(() => saveNow(true), 700);
        };

        // 供系统返回键/手势返回时调用，先保存再离开编辑页
        this.flushNoteSave = async () => {
            clearTimeout(this.noteSaveTimer);
            await saveNow(true);
        };

        titleEl.addEventListener('input', scheduleSave);
        contentEl.addEventListener('input', () => { updateChar(); scheduleSave(); });

        // 返回列表前自动保存
        document.getElementById('note-back-btn').addEventListener('click', async () => {
            clearTimeout(this.noteSaveTimer);
            await saveNow(true);
            if (history.state && history.state.view === 'noteEditor') {
                history.back();
            } else {
                this.renderNoteModule(container);
            }
        });

        const delBtn = document.getElementById('note-delete-btn');
        if (delBtn) {
            delBtn.addEventListener('click', async () => {
                if (!this.currentNoteId) return;
                if (confirm('确定删除这篇记事吗？')) {
                    clearTimeout(this.noteSaveTimer);
                    this.noteDirty = false;
                    this.flushNoteSave = null;
                    await DB.remove('notes', this.currentNoteId);
                    if (history.state && history.state.view === 'noteEditor') {
                        history.back();
                    } else {
                        this.renderNoteModule(container);
                    }
                }
            });
        }

        // 自动聚焦
        if (!note) setTimeout(() => titleEl.focus(), 50);
    },

    async openNoteById(noteId) {
        try {
            const notes = await DB.list('notes');
            const note = (notes || []).find(n => n.id === noteId);
            if (note) {
                this.openNoteEditor(note, true);
            } else {
                this.renderNoteModule(this.noteContainer || document.getElementById('module-content'));
            }
        } catch (e) {
            this.renderNoteModule(this.noteContainer || document.getElementById('module-content'));
        }
    },

    // ==========================================
    // 3. 随手记账 (Expense)
    // ==========================================
    renderExpenseModule(container) {
        if (!container) return;
        container.innerHTML = `
            <div class="space-y-4">
                <!-- 仪表盘 -->
                <div class="bg-blue-600 rounded-2xl p-4 text-white shadow-lg space-y-2">
                    <div class="flex justify-between items-center">
                        <div class="text-xs opacity-80">本期报销总额</div>
                        <select id="expense-time-filter" class="bg-blue-700/50 text-white text-[10px] rounded-lg px-2 py-1 border-none outline-none cursor-pointer">
                            <option value="all">全部账目</option>
                            <option value="month" selected>本月报销</option>
                            <option value="lastMonth">上月报销</option>
                        </select>
                    </div>
                    <div id="expense-total" class="text-2xl font-bold">¥ 0.00</div>
                </div>

                <div class="space-y-2.5 bg-slate-800/60 border border-slate-700/60 rounded-2xl p-4 shadow-lg">
                    <div class="flex gap-2">
                        <input type="number" step="0.01" id="expense-amount" placeholder="金额 (元)" class="app-input !bg-slate-900/60 flex-1">
                        <select id="expense-type" class="bg-slate-900/80 text-slate-200 text-xs border border-slate-700 rounded-xl px-3 py-2 outline-none">
                            <option value="expense">🔴 支出</option>
                            <option value="income">🟢 收入</option>
                        </select>
                    </div>
                    <select id="expense-cat" class="w-full bg-slate-900/80 text-slate-200 text-xs border border-slate-700 rounded-xl px-3 py-2 outline-none">
                        <option value="餐饮">🍽️ 餐饮</option>
                        <option value="交通">🚗 交通</option>
                        <option value="办公">💻 办公</option>
                        <option value="其他">📝 其他</option>
                    </select>
                    <input type="text" id="expense-desc" placeholder="报销说明..." class="app-input !bg-slate-900/60">
                    
                    <!-- 图片上传 -->
                    <input type="file" id="expense-file" accept="image/*" class="hidden">
                    <button id="upload-img-btn" class="w-full py-2 text-xs border border-dashed border-slate-600 text-slate-400 rounded-xl cursor-pointer">📷 上传凭证图片</button>
                    <div id="img-preview" class="text-xs text-emerald-400 mt-1 hidden text-center">✓ 凭证已就绪（可点击预览）</div>
                    
                    <button id="add-expense-btn" class="btn-primary cursor-pointer w-full">提交报销单</button>
                </div>
                
                <div class="flex justify-between items-center text-xs text-slate-400 px-1">
                    <span>收支明细账本</span>
                    <button onclick="window.print()" class="text-blue-400 cursor-pointer">🖨️ 打印报销单</button>
                </div>
                <div id="expense-list" class="space-y-2.5 pb-4">
                    <div class="text-center py-8 text-slate-400 text-sm">正在加载账目...</div>
                </div>
            </div>

            <!-- 图片预览弹窗 -->
            <div id="lightbox" class="hidden fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" onclick="this.classList.add('hidden')">
                <div class="relative max-w-lg w-full bg-slate-900 rounded-2xl p-3 border border-slate-700" onclick="event.stopPropagation()">
                    <div class="flex justify-between items-center mb-2">
                        <span class="text-xs text-slate-300 font-semibold">凭证详情</span>
                        <button onclick="document.getElementById('lightbox').classList.add('hidden')" class="text-slate-400 hover:text-white text-sm">✕ 关闭</button>
                    </div>
                    <img id="lightbox-img" src="" class="w-full rounded-xl object-contain max-h-[70vh]">
                </div>
            </div>
        `;

        let tempImageBase64 = null;

        // 时间维度筛选：全部 / 本月 / 上月
        this.expenseFilter = 'month';
        const filterSel = document.getElementById('expense-time-filter');
        if (filterSel) {
            filterSel.value = this.expenseFilter;
            filterSel.addEventListener('change', (e) => {
                this.expenseFilter = e.target.value;
                this.loadExpenses();
            });
        }

        document.getElementById('upload-img-btn').addEventListener('click', () => {
            document.getElementById('expense-file').click();
        });

        document.getElementById('expense-file').addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (file) {
                try {
                    const previewText = document.getElementById('img-preview');
                    previewText.textContent = '压缩中...';
                    previewText.classList.remove('hidden');
                    
                    tempImageBase64 = await this.compressImage(file);
                    
                    previewText.textContent = '✓ 凭证已就绪（可点击查看）';
                    previewText.classList.add('cursor-pointer', 'underline');
                    previewText.onclick = () => {
                        document.getElementById('lightbox-img').src = tempImageBase64;
                        document.getElementById('lightbox').classList.remove('hidden');
                    };
                } catch (err) {
                    alert('图片处理失败: ' + err.message);
                }
            }
        });

        document.getElementById('add-expense-btn').addEventListener('click', () => {
            this.addExpense(tempImageBase64);
            tempImageBase64 = null;
        });

        this.loadExpenses();
    },

    async compressImage(file) {
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = (e) => {
                const img = new Image();
                img.onload = () => {
                    const canvas = document.createElement('canvas');
                    let width = img.width;
                    let height = img.height;
                    const max_size = 800; // 限制最大800px，压缩比例适中

                    if (width > height && width > max_size) {
                        height *= max_size / width;
                        width = max_size;
                    } else if (height > max_size) {
                        width *= max_size / height;
                        height = max_size;
                    }

                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, width, height);
                    resolve(canvas.toDataURL('image/jpeg', 0.7)); // 稍微降低质量以提升存取速度
                };
                img.src = e.target.result;
            };
            reader.readAsDataURL(file);
        });
    },

    async loadExpenses() {
        const listEl = document.getElementById('expense-list');
        const totalEl = document.getElementById('expense-total');
        if (!listEl) return;
        try {
            const data = await DB.list('expenses');
            if (!data || data.length === 0) {
                listEl.innerHTML = '<div class="text-center py-8 text-slate-400 text-sm">暂无记账明细</div>';
                if(totalEl) totalEl.textContent = '¥ 0.00';
                return;
            }
            
            const now = new Date();
            const currentMonth = now.getMonth();
            const currentYear = now.getFullYear();

            // 根据选择的时间维度过滤
            const filteredData = data.filter(item => {
                if (this.expenseFilter === 'all') return true;
                if (!item.created_at) return false;
                const d = new Date(item.created_at);
                if (this.expenseFilter === 'month') {
                    return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
                }
                if (this.expenseFilter === 'lastMonth') {
                    const lastMonth = currentMonth === 0 ? 11 : currentMonth - 1;
                    const year = currentMonth === 0 ? currentYear - 1 : currentYear;
                    return d.getMonth() === lastMonth && d.getFullYear() === year;
                }
                return true;
            });

            const total = filteredData.reduce((sum, item) => sum + (item.type === 'expense' ? Number(item.amount) : -Number(item.amount)), 0);
            if(totalEl) totalEl.textContent = `¥ ${total.toFixed(2)}`;

            if (filteredData.length === 0) {
                listEl.innerHTML = '<div class="text-center py-8 text-slate-400 text-sm">该时间段暂无报销记录</div>';
                return;
            }

            listEl.innerHTML = filteredData.map(item => `
                <div class="flex items-center justify-between p-3.5 rounded-xl bg-slate-800/60 border border-slate-700/50 shadow-sm">
                    <div class="flex items-center space-x-3">
                        ${item.image_url ? `<img src="${item.image_url}" class="expense-thumb w-10 h-10 rounded-lg object-cover cursor-pointer border border-slate-700" data-img="${escapeAttr(item.image_url)}" title="点击查看凭证">` : '<div class="w-10 h-10 rounded-lg bg-slate-700/50 flex items-center justify-center text-[10px] text-slate-400">无</div>'}
                        <div>
                            <div class="flex items-center gap-2">
                                <span class="text-xs px-2 py-0.5 rounded bg-slate-700 text-slate-300">${escapeHtml(item.category || '其他')}</span>
                                <div class="text-sm font-medium text-white">${escapeHtml(item.description || '未命名')}</div>
                            </div>
                            <div class="text-[10px] text-slate-400 mt-1">${item.created_at ? new Date(item.created_at).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}</div>
                        </div>
                    </div>
                    <div class="flex items-center space-x-3">
                        <span class="text-sm font-bold ${item.type === 'income' ? 'text-emerald-400' : 'text-amber-400'}">
                            ${item.type === 'income' ? '+' : '-'}${Number(item.amount).toFixed(2)}
                        </span>
                        <button data-id="${item.id}" class="expense-del-btn text-slate-500 hover:text-red-400 text-xs">🗑️</button>
                    </div>
                </div>
            `).join('');

            listEl.querySelectorAll('.expense-thumb').forEach(thumb => {
                thumb.addEventListener('click', () => {
                    document.getElementById('lightbox-img').src = thumb.getAttribute('data-img');
                    document.getElementById('lightbox').classList.remove('hidden');
                });
            });

            listEl.querySelectorAll('.expense-del-btn').forEach(btn => {
                btn.addEventListener('click', () => this.deleteExpense(btn.getAttribute('data-id')));
            });
        } catch (err) {
            listEl.innerHTML = `<div class="text-center py-6 text-red-400 text-sm">加载失败: ${err.message}</div>`;
        }
    },

    async addExpense(imageBase64) {
        const amountEl = document.getElementById('expense-amount');
        const typeEl = document.getElementById('expense-type');
        const catEl = document.getElementById('expense-cat');
        const descEl = document.getElementById('expense-desc');

        const amount = amountEl ? parseFloat(amountEl.value) : NaN;
        const type = typeEl ? typeEl.value : 'expense';
        const category = catEl ? catEl.value : '其他';
        const description = descEl ? descEl.value.trim() : '';

        if (isNaN(amount) || amount <= 0) {
            alert('请输入有效的金额');
            return;
        }
        try {
            await DB.insert('expenses', { 
                amount, 
                type, 
                category, 
                description, 
                image_url: imageBase64 || null 
            });
            if (amountEl) amountEl.value = '';
            if (descEl) descEl.value = '';
            document.getElementById('img-preview').classList.add('hidden');
            this.loadExpenses();
        } catch (err) {
            alert('记账失败: ' + err.message);
        }
    },

    async deleteExpense(id) {
        try {
            await DB.remove('expenses', id);
            this.loadExpenses();
        } catch (err) {
            console.error(err);
        }
    },

    // ==========================================
    // 4. 客户通讯录 (Contacts)
    // ==========================================
    contactsContainer: null,
    contactsData: [],
    callLogsData: [],
    contactsKeyword: '',
    currentContact: null,

    formatFullTime(iso) {
        if (!iso) return '';
        return new Date(iso).toLocaleString('zh-CN', {
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
        });
    },

    renderContactsModule(container) {
        if (!container) return;
        this.contactsContainer = container;
        this.contactsKeyword = '';
        this.currentContact = null;
        container.innerHTML = `
            <div class="space-y-4">
                <!-- 添加客户 -->
                <div class="space-y-2.5 bg-slate-800/60 border border-slate-700/60 rounded-2xl p-4 shadow-lg">
                    <input type="text" id="contact-name" placeholder="客户姓名" class="app-input !bg-slate-900/60">
                    <input type="tel" id="contact-phone" placeholder="联系电话" class="app-input !bg-slate-900/60">
                    <button id="add-contact-btn" class="btn-primary cursor-pointer">添加客户</button>
                </div>

                <!-- 搜索 -->
                <div class="relative">
                    <input type="search" id="contact-search" placeholder="🔍 搜索客户姓名或电话..." class="app-input !bg-slate-900/60">
                </div>

                <div class="flex justify-between items-center text-xs text-slate-400 px-1">
                    <span id="contact-count-label">全部客户</span>
                    <span id="contact-time-badge" class="font-mono"></span>
                </div>

                <!-- 客户列表 -->
                <div id="contact-list" class="space-y-2.5 pb-4">
                    <div class="text-center py-8 text-slate-400 text-sm">正在加载客户...</div>
                </div>
            </div>
        `;

        const timeBadge = document.getElementById('contact-time-badge');
        if (timeBadge) timeBadge.textContent = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });

        document.getElementById('add-contact-btn').addEventListener('click', () => this.addContact());

        document.getElementById('contact-search').addEventListener('input', (e) => {
            this.contactsKeyword = e.target.value;
            this.renderContactsList();
        });

        this.loadContactsData();
    },

    async loadContactsData() {
        const listEl = document.getElementById('contact-list');
        if (!listEl) return;
        try {
            const [contacts, logs] = await Promise.all([
                DB.list('contacts'),
                DB.list('call_logs')
            ]);
            this.contactsData = contacts || [];
            this.callLogsData = logs || [];
            this.renderContactsList();
        } catch (err) {
            listEl.innerHTML = `<div class="text-center py-6 text-red-400 text-sm">加载失败: ${err.message}</div>`;
        }
    },

    renderContactsList() {
        const listEl = document.getElementById('contact-list');
        const countLabel = document.getElementById('contact-count-label');
        if (!listEl) return;

        const kw = (this.contactsKeyword || '').trim().toLowerCase();
        const filtered = this.contactsData.filter(c => {
            if (!kw) return true;
            return (c.name || '').toLowerCase().includes(kw) || (c.phone || '').toLowerCase().includes(kw);
        });

        if (countLabel) {
            countLabel.textContent = kw
                ? `搜索到 ${filtered.length} 位客户（共 ${this.contactsData.length} 位）`
                : `全部客户（${this.contactsData.length}）`;
        }

        if (filtered.length === 0) {
            listEl.innerHTML = `
                <div class="text-center py-12 bg-slate-800/30 rounded-2xl border border-slate-800">
                    <div class="text-3xl mb-2">📇</div>
                    <div class="text-slate-400 text-sm">${kw ? '没有匹配的客户，换个关键词试试' : '还没有客户，点击上方添加第一位客户'}</div>
                </div>
            `;
            return;
        }

        listEl.innerHTML = filtered.map(c => {
            const logs = this.callLogsData.filter(l => l.contact_id === c.id);
            const initial = (c.name || '客').trim().slice(0, 1);
            return `
                <div class="contact-card flex items-center justify-between p-3.5 rounded-xl bg-slate-800/60 border border-slate-700/50 shadow-sm cursor-pointer transition-all hover:bg-slate-800" data-id="${c.id}">
                    <div class="flex items-center space-x-3 flex-1 min-w-0">
                        <div class="w-10 h-10 rounded-full bg-rose-500/20 text-rose-400 flex items-center justify-center text-sm font-bold shrink-0">${escapeHtml(initial)}</div>
                        <div class="min-w-0">
                            <div class="text-sm font-semibold text-white truncate">${escapeHtml(c.name || '未命名客户')}</div>
                            <div class="text-xs text-slate-400 mt-0.5">📞 ${escapeHtml(c.phone || '未填写电话')}</div>
                        </div>
                    </div>
                    <div class="text-right shrink-0 ml-2">
                        <div class="text-[11px] text-rose-400 font-semibold">通话 ${logs.length} 次</div>
                        <div class="text-[10px] text-slate-500 mt-1">${c.created_at ? new Date(c.created_at).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' }) : ''}</div>
                    </div>
                </div>
            `;
        }).join('');

        listEl.querySelectorAll('.contact-card').forEach(card => {
            card.addEventListener('click', () => {
                const id = card.getAttribute('data-id');
                const contact = this.contactsData.find(c => c.id === id);
                if (contact) this.openContactDetail(contact);
            });
        });
    },

    async addContact() {
        const nameEl = document.getElementById('contact-name');
        const phoneEl = document.getElementById('contact-phone');
        const name = nameEl ? nameEl.value.trim() : '';
        const phone = phoneEl ? phoneEl.value.trim() : '';

        if (!name) { alert('请输入客户姓名'); return; }
        if (!phone) { alert('请输入联系电话'); return; }

        try {
            await DB.insert('contacts', { name, phone });
            if (nameEl) nameEl.value = '';
            if (phoneEl) phoneEl.value = '';
            await this.loadContactsData();
        } catch (err) {
            alert('添加失败: ' + err.message);
        }
    },

    // 客户详情 + 通话记录
    openContactDetail(contact, skipHistory = false) {
        const container = this.contactsContainer || document.getElementById('module-content');
        if (!container) return;
        if (!skipHistory) this.pushHistory({ view: 'contact', contactId: contact.id });
        this.currentContact = contact;

        const logs = this.callLogsData
            .filter(l => l.contact_id === contact.id)
            .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

        container.innerHTML = `
            <div class="space-y-4">
                <div class="flex items-center justify-between pb-2 border-b border-slate-700/50">
                    <button id="contact-back-btn" class="flex items-center text-sm text-blue-200 hover:text-white transition-colors cursor-pointer">
                        <svg class="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"></path></svg>
                        通讯录
                    </button>
                    <button id="contact-delete-btn" class="text-xs text-slate-500 hover:text-red-400 cursor-pointer">🗑️ 删除客户</button>
                </div>

                <!-- 客户信息卡片 -->
                <div class="p-4 rounded-2xl bg-slate-800/60 border border-slate-700/50 space-y-2 shadow-sm">
                    <div class="flex items-center space-x-3">
                        <div class="w-12 h-12 rounded-full bg-rose-500/20 text-rose-400 flex items-center justify-center text-lg font-bold">${escapeHtml((contact.name || '客').trim().slice(0, 1))}</div>
                        <div>
                            <div class="text-base font-bold text-white">${escapeHtml(contact.name || '未命名客户')}</div>
                            <div class="text-xs text-slate-400 mt-0.5">📞 ${escapeHtml(contact.phone || '未填写电话')}</div>
                        </div>
                    </div>
                    <div class="text-[11px] text-slate-500 pt-2 border-t border-slate-700/30 flex justify-between">
                        <span>添加时间（自动记录）</span>
                        <span>${this.formatFullTime(contact.created_at)}</span>
                    </div>
                </div>

                <!-- 通话记录汇总 -->
                <div class="p-4 rounded-2xl bg-slate-800/60 border border-slate-700/50 shadow-sm flex items-center justify-between">
                    <div>
                        <div class="text-[11px] text-slate-400">累计通话</div>
                        <div class="text-xl font-bold text-rose-400 mt-0.5">${logs.length} <span class="text-xs font-normal text-slate-400">次</span></div>
                    </div>
                    <div class="text-[10px] text-slate-500 text-right leading-relaxed">最近一次<br>${logs.length ? this.formatFullTime(logs[0].created_at) : '—'}</div>
                </div>

                <!-- 新增通话记录 -->
                <div class="space-y-2.5 p-4 rounded-2xl bg-slate-800/60 border border-slate-700/50 shadow-sm">
                    <textarea id="call-content-input" rows="3" placeholder="记录本次通话内容：聊了什么、客户需求、下一步安排..." class="app-input !bg-slate-900/60 resize-none"></textarea>
                    <button id="add-call-btn" class="btn-primary cursor-pointer">📞 记录一次通话</button>
                </div>

                <div class="flex justify-between items-center text-xs text-slate-400 px-1">
                    <span>通话内容记录（${logs.length}）</span>
                    <span id="call-time-badge" class="font-mono"></span>
                </div>

                <div id="call-log-list" class="space-y-2.5 pb-4">
                    ${logs.length === 0
                        ? '<div class="text-center py-8 bg-slate-800/30 rounded-2xl border border-slate-800 text-slate-400 text-sm">还没有通话记录，打完电话来记一笔吧</div>'
                        : logs.map(l => `
                            <div class="p-3.5 rounded-xl bg-slate-800/60 border border-slate-700/50 shadow-sm space-y-2">
                                <div class="flex justify-between items-start gap-2">
                                    <span class="text-[10px] text-slate-500">${this.formatFullTime(l.created_at)}</span>
                                    <button data-id="${l.id}" class="call-del-btn text-slate-500 hover:text-red-400 text-[11px]">删除</button>
                                </div>
                                <p class="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed">${escapeHtml(l.content || '')}</p>
                            </div>
                        `).join('')}
                </div>
            </div>
        `;

        const timeBadge = document.getElementById('call-time-badge');
        if (timeBadge) timeBadge.textContent = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });

        document.getElementById('contact-back-btn').addEventListener('click', () => {
            if (history.state && history.state.view === 'contact') {
                history.back();
            } else {
                this.renderContactsModule(container);
            }
        });

        document.getElementById('add-call-btn').addEventListener('click', () => this.addCallLog());

        document.getElementById('contact-delete-btn').addEventListener('click', async () => {
            if (!confirm(`确定删除客户「${contact.name}」及其全部通话记录吗？`)) return;
            try {
                const related = this.callLogsData.filter(l => l.contact_id === contact.id);
                for (const l of related) await DB.remove('call_logs', l.id);
                await DB.remove('contacts', contact.id);
                if (history.state && history.state.view === 'contact') {
                    history.back();
                } else {
                    this.renderContactsModule(container);
                }
            } catch (err) {
                alert('删除失败: ' + err.message);
            }
        });

        container.querySelectorAll('.call-del-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                const id = btn.getAttribute('data-id');
                if (!confirm('删除这条通话记录？')) return;
                try {
                    await DB.remove('call_logs', id);
                    this.callLogsData = await DB.list('call_logs');
                    this.openContactDetail(contact, true);
                } catch (err) { console.error(err); }
            });
        });
    },

    async openContactById(contactId) {
        try {
            const [contacts, logs] = await Promise.all([
                DB.list('contacts'),
                DB.list('call_logs')
            ]);
            this.contactsData = contacts || [];
            this.callLogsData = logs || [];
            const contact = this.contactsData.find(c => c.id === contactId);
            if (contact) {
                this.openContactDetail(contact, true);
            } else {
                this.renderContactsModule(this.contactsContainer || document.getElementById('module-content'));
            }
        } catch (e) {
            this.renderContactsModule(this.contactsContainer || document.getElementById('module-content'));
        }
    },

    async addCallLog() {
        const input = document.getElementById('call-content-input');
        const content = input ? input.value.trim() : '';
        if (!content) { alert('请填写本次通话内容'); return; }
        if (!this.currentContact) return;
        try {
            await DB.insert('call_logs', { contact_id: this.currentContact.id, content });
            this.callLogsData = await DB.list('call_logs');
            // 同时刷新客户列表缓存里的通话计数
            this.openContactDetail(this.currentContact, true);
        } catch (err) {
            alert('记录失败: ' + err.message);
        }
    },

    // ==========================================
    // 5. 云端管理
    // ==========================================
    renderCloudModule(container) {
        if (!container) return;
        this.cloudContainer = container;
        container.innerHTML = `
            <div class="space-y-4">
                <div class="p-4 rounded-xl bg-slate-800/60 border border-slate-700/50 space-y-3 shadow-sm">
                    <h3 class="font-semibold text-white text-sm flex items-center justify-between">
                        <span>Supabase 云端连接</span>
                        <span id="cloud-status-badge" class="text-[10px] ${cloudReady ? 'bg-emerald-500/20 text-emerald-400' : 'bg-amber-500/20 text-amber-400'} px-2 py-0.5 rounded">${cloudReady ? '在线同步' : '本地模式'}</span>
                    </h3>
                    <div class="text-xs text-slate-300 space-y-1.5">
                        <div><span class="text-slate-400">URL:</span> <code class="text-blue-300">${config.url}</code></div>
                        <div><span class="text-slate-400">时间同步:</span> <span id="cloud-time-status" class="font-mono">实时</span></div>
                    </div>
                </div>

                <!-- 云端操作 -->
                <div class="p-4 rounded-xl bg-slate-800/60 border border-slate-700/50 space-y-3 shadow-sm">
                    <h3 class="font-semibold text-white text-sm">云端工具</h3>
                    <div class="grid grid-cols-2 gap-2">
                        <button id="cloud-recheck-btn" class="py-2 text-xs rounded-xl border border-slate-700 text-slate-300 hover:bg-slate-700/50 transition-colors cursor-pointer">🔄 重新检测连接</button>
                        <button id="cloud-sync-btn" class="py-2 text-xs rounded-xl border border-blue-500/30 text-blue-300 hover:bg-blue-900/30 transition-colors cursor-pointer font-bold">🚀 上传离线数据</button>
                        <button id="cloud-clear-cache-btn" class="py-2 text-xs rounded-xl border border-slate-700 text-slate-300 hover:bg-slate-700/50 transition-colors cursor-pointer">🧹 清理本地缓存</button>
                    </div>
                    <div id="cloud-action-msg" class="text-[11px] text-slate-400 hidden"></div>
                </div>

                <div class="p-4 rounded-xl bg-slate-800/60 border border-slate-700/50 space-y-2 shadow-sm">
                    <h3 class="font-semibold text-white text-sm">云端数据表清单</h3>
                    <p class="text-xs text-slate-300">${cloudReady ? '所有数据实时双向同步至 Supabase 云端空间：' : '云端数据表尚未创建，当前数据暂存本地浏览器（localStorage）。在 Supabase SQL Editor 执行建表脚本后刷新页面即可自动开启云同步：'}</p>
                    <ul class="text-xs text-slate-400 list-disc list-inside space-y-1 pt-1">
                        <li><code>todos</code> - 代办任务（含优先级与截止日期）</li>
                        <li><code>notes</code> - 灵感记事便签</li>
                        <li><code>expenses</code> - 收支流水账本</li>
                    </ul>
                </div>
            </div>
        `;
        const timeStatus = document.getElementById('cloud-time-status');
        if (timeStatus) timeStatus.textContent = new Date().toLocaleTimeString('zh-CN');

        const msgEl = document.getElementById('cloud-action-msg');
        const showMsg = (text, colorClass = 'text-slate-400') => {
            if (!msgEl) return;
            msgEl.className = `text-[11px] ${colorClass}`;
            msgEl.textContent = text;
        };

        // 同步本地数据至云端
        const syncBtn = document.getElementById('cloud-sync-btn');
        if (syncBtn) {
            syncBtn.addEventListener('click', async () => {
                if (!cloudReady || !client) { alert('云端未连接，无法同步'); return; }
                if (!confirm('确定将本地所有记录上传至云端吗？\\n此操作会尝试补充缺失的记录。')) return;
                
                syncBtn.disabled = true;
                syncBtn.textContent = '同步中...';
                
                const tables = ['todos', 'notes', 'expenses', 'contacts'];
                let count = 0;
                
                for (const table of tables) {
                    const localData = LocalStore.all(table);
                    for (const item of localData) {
                        try {
                            // 直接 insert，如果 ID 已存在 Supabase 会自动忽略（或者您可以根据需要更改逻辑）
                            const { error } = await client.from(table).insert([item]);
                            if (!error) count++;
                        } catch (e) { continue; }
                    }
                }
                
                syncBtn.disabled = false;
                syncBtn.textContent = '🚀 上传离线数据';
                showMsg(`同步完成！共尝试上传 ${count} 条记录。`, 'text-emerald-400');
            });
        }

        // 重新检测云端连接
        const recheckBtn = document.getElementById('cloud-recheck-btn');
        if (recheckBtn) {
            recheckBtn.addEventListener('click', async () => {
                recheckBtn.disabled = true;
                recheckBtn.textContent = '检测中...';
                await this.checkCloud();
                const badge = document.getElementById('cloud-status-badge');
                if (badge) {
                    badge.textContent = cloudReady ? '在线同步' : '本地模式';
                    badge.className = `text-[10px] ${cloudReady ? 'bg-emerald-500/20 text-emerald-400' : 'bg-amber-500/20 text-amber-400'} px-2 py-0.5 rounded`;
                }
                recheckBtn.disabled = false;
                recheckBtn.textContent = '🔄 重新检测连接';
                showMsg(cloudReady ? '检测完成：云端连接正常，数据将同步到 Supabase。' : '检测完成：云端暂不可用，当前为本地模式。', cloudReady ? 'text-emerald-400' : 'text-amber-400');
            });
        }

        // 清理本地缓存（不影响云端数据）
        const clearBtn = document.getElementById('cloud-clear-cache-btn');
        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                if (!confirm('确定清理本地缓存吗？\n只会清除本机浏览器中暂存的数据，云端 Supabase 中的数据不受影响。')) return;
                const keys = [];
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (k && k.startsWith('workspace_')) keys.push(k);
                }
                keys.forEach(k => localStorage.removeItem(k));
                showMsg(`已清理 ${keys.length} 项本地缓存，云端数据未受影响。`, 'text-emerald-400');
            });
        }
    }
};

// HTML 属性转义
function escapeAttr(str) {
    if (!str) return '';
    return String(str).replace(/[&<>'"]/g,
        tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
    );
}

// HTML 转义防注入
function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/[&<>'"]/g,
        tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
    );
}

window.App = App;
if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', () => App.init());
} else {
    App.init();
}
