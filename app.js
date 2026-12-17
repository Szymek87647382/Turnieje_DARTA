/* DartsArena — GitHub Pages + Supabase (Konta Graczy, Lobby Online 6-cyfrowe, Statystyki łączne, Turnieje) */
const CHECKOUTS = {
  170:"T20 T20 BULL",167:"T20 T19 BULL",164:"T20 T18 BULL",161:"T20 T17 BULL",160:"T20 T20 D20",
  158:"T20 T20 D19",157:"T20 T19 D20",156:"T20 T20 D18",155:"T20 T19 D19",154:"T20 T18 D20",
  153:"T20 T19 D18",152:"T20 T20 D16",151:"T20 T17 D20",150:"T20 T18 D18",149:"T20 T19 D16",
  148:"T20 T16 D20",147:"T20 T17 D18",146:"T20 T18 D16",145:"T20 T15 D20",144:"T20 T20 D12",
  140:"T20 T20 D10",138:"T20 T18 D12",136:"T20 T20 D8",132:"BULL BULL D16",130:"T20 20 BULL",
  121:"T20 11 BULL",120:"T20 20 D20",116:"T20 16 D20",110:"T20 18 D16",107:"T19 18 D16",
  104:"T18 18 D16",101:"T20 9 D16",100:"T20 D20",96:"T20 D18",92:"T20 D16",88:"T20 D14",
  84:"T20 D12",80:"T20 D10",76:"T20 D8",72:"T16 D12",68:"T20 D4",64:"T16 D8",60:"20 D20",
  56:"T16 D4",52:"20 D16",48:"16 D16",44:"12 D16",40:"D20",36:"D18",32:"D16",24:"D12",
  20:"D10",16:"D8",12:"D6",8:"D4",4:"D2",2:"D1"
};

const DB_KEY = "darts_arena_local_db_v1";

const app = {
  sb: null,
  isCloud: false,
  role: null, // 'admin' | 'player' | 'board'
  user: null,
  playerAccount: null,
  playerNick: null,
  assignedBoardCode: null,
  tournament: null,
  boards: [],
  players: [],
  matches: [],
  activeMatch: null,
  activeLobby: null,
  realtimeSub: null,
  lobbySub: null,
  _pendingCheckout: null,

  // Stan klawiatury meczu
  inputMode: localStorage.getItem("da_input_mode") || "sum", // 'sum' | 'dart' | 'td'
  sumBuf: "",
  dartBuf: "",
  currentDarts: [],
  tdMod: "S",

  init() {
    const cfg = window.SUPABASE_CONFIG || {};
    if (cfg.URL && cfg.ANON_KEY && window.supabase) {
      this.sb = window.supabase.createClient(cfg.URL, cfg.ANON_KEY);
      this.isCloud = true;
      const b = document.getElementById("conn-badge");
      b.textContent = "Supabase Live";
      b.className = "badge badge-live";
    }
    const savedTheme = localStorage.getItem("da_theme") || "default";
    document.body.dataset.theme = savedTheme;
    this.generateRandomCode();
    document.addEventListener("keydown", (e) => this.handlePhysicalKey(e));
    this.restoreSession();
  },

  localRead() {
    try { return JSON.parse(localStorage.getItem(DB_KEY)) || { tournaments: [], boards: [], players: [], matches: [], admins: [] }; }
    catch { return { tournaments: [], boards: [], players: [], matches: [], admins: [] }; }
  },
  localWrite(db) { localStorage.setItem(DB_KEY, JSON.stringify(db)); },
  uid() { return crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2); },

  async hashPass(pass) {
    if (!window.crypto || !crypto.subtle) return btoa(pass);
    const enc = new TextEncoder().encode("darts_salt_" + pass);
    const buf = await crypto.subtle.digest("SHA-256", enc);
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
  },

  restoreSession() {
    const s = localStorage.getItem("da_session");
    if (!s) return;
    try {
      const data = JSON.parse(s);
      if (data.role === "admin") {
        this.role = "admin";
        this.user = data.user;
        this.updateBadges();
        this.loadAdminTournaments();
      } else if (data.role === "player_account" && data.account) {
        this.role = "player";
        this.playerAccount = data.account;
        this.playerNick = data.account.nick;
        this.updateBadges();
        this.openPlayerHub();
      }
    } catch {}
  },

  updateBadges() {
    const ub = document.getElementById("user-badge");
    const lo = document.getElementById("btn-logout");
    if (!this.role) {
      ub.classList.add("hidden"); lo.classList.add("hidden"); return;
    }
    ub.classList.remove("hidden"); lo.classList.remove("hidden");
    if (this.role === "admin") ub.textContent = "Admin: " + (this.user?.email || "local");
    if (this.role === "player") ub.textContent = "Gracz: " + this.playerNick;
    if (this.role === "board") ub.textContent = "Tarcza: " + this.assignedBoardCode;
  },

  showView(id) {
    document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
    document.getElementById(id).classList.add("active");
    document.getElementById("topbar").classList.toggle("hidden", id === "view-match");
  },

  goHome() {
    if (this.role === "admin") this.loadAdminTournaments();
    else if (this.role === "player" && this.playerAccount) this.openPlayerHub();
    else this.logout();
  },

  logout() {
    if (this.realtimeSub && this.sb) { this.sb.removeChannel(this.realtimeSub); this.realtimeSub = null; }
    if (this.lobbySub && this.sb) { this.sb.removeChannel(this.lobbySub); this.lobbySub = null; }
    localStorage.removeItem("da_session");
    this.role = null; this.user = null; this.playerAccount = null; this.playerNick = null;
    this.tournament = null; this.activeLobby = null; this.assignedBoardCode = null;
    this.updateBadges();
    this.showView("view-auth");
  },

  switchAuthTab(tab) {
    document.querySelectorAll(".auth-tabs .tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
    ["admin", "player", "board"].forEach(t => document.getElementById("auth-" + t).classList.toggle("hidden", t !== tab));
  },

  setTheme(theme) {
    document.body.dataset.theme = theme;
    localStorage.setItem("da_theme", theme);
  },

  /* ================= AUTH: ADMIN ================= */
  async adminRegister() {
    const rawLogin = document.getElementById("admin-email").value.trim().toLowerCase();
    const email = rawLogin.includes("@") ? rawLogin : `${rawLogin}@darts.local`;
    const password = document.getElementById("admin-pass").value;
    if (!email || password.length < 4) return alert("Podaj poprawny login i hasło (min. 4 znaki).");
    if (this.isCloud) {
      const { error } = await this.sb.auth.signUp({ email, password });
      if (error) return alert(error.message);
      alert("Konto utworzone! Możesz się teraz zalogować.");
    } else {
      const db = this.localRead();
      if (db.admins.find(a => a.email === email)) return alert("Taki administrator już istnieje.");
      db.admins.push({ id: this.uid(), email, password });
      this.localWrite(db);
      alert("Lokalne konto administratora utworzone.");
    }
  },

  async adminLogin() {
    const rawLogin = document.getElementById("admin-email").value.trim().toLowerCase();
    const email = rawLogin.includes("@") ? rawLogin : `${rawLogin}@darts.local`;
    const password = document.getElementById("admin-pass").value;
    if (this.isCloud) {
      const { data, error } = await this.sb.auth.signInWithPassword({ email, password });
      if (error) return alert(error.message);
      this.user = data.user;
    } else {
      const db = this.localRead();
      const adm = db.admins.find(a => a.email === email && a.password === password);
      if (!adm) return alert("Nieprawidłowy login lub hasło.");
      this.user = adm;
    }
    this.role = "admin";
    localStorage.setItem("da_session", JSON.stringify({ role: "admin", user: this.user }));
    this.updateBadges();
    this.loadAdminTournaments();
  },

  /* ================= AUTH: KONTO GRACZA (BEZ E-MAILA) ================= */
  async playerAccountRegister() {
    const nick = document.getElementById("player-nick").value.trim();
    const pass = document.getElementById("player-acc-pass").value;
    if (!nick || nick.length < 2) return alert("Wpisz nick (minimum 2 znaki).");
    if (!pass || pass.length < 3) return alert("Wpisz hasło do konta (minimum 3 znaki).");
    if (!this.isCloud) return alert("Konta graczy i Lobby Online wymagają połączenia z Supabase.");

    const password_hash = await this.hashPass(pass);
    const { data: existing } = await this.sb.from("player_accounts").select("id").ilike("nick", nick).maybeSingle();
    if (existing) return alert(`Nick „${nick}” jest już zajęty.`);

    const { data, error } = await this.sb.from("player_accounts").insert({ nick, password_hash }).select().single();
    if (error) return alert("Błąd rejestracji: " + error.message);

    this.role = "player";
    this.playerAccount = data;
    this.playerNick = data.nick;
    localStorage.setItem("da_session", JSON.stringify({ role: "player_account", account: data }));
    this.updateBadges();
    await this.openPlayerHub();
  },

  async playerAccountLogin() {
    const nick = document.getElementById("player-nick").value.trim();
    const pass = document.getElementById("player-acc-pass").value;
    if (!nick || !pass) return alert("Wpisz nick i hasło do konta.");
    if (!this.isCloud) return alert("Konta graczy i Lobby Online wymagają połączenia z Supabase.");

    const password_hash = await this.hashPass(pass);
    const legacy_hash = btoa(pass);
    const { data, error } = await this.sb.from("player_accounts").select("*").ilike("nick", nick).maybeSingle();
    if (error) return alert("Błąd logowania: " + error.message);
    if (!data) return alert("Nie znaleziono konta o takim nicku.");
    if (data.password_hash !== password_hash && data.password_hash !== legacy_hash) {
      return alert("Nieprawidłowe hasło do konta.");
    }

    this.role = "player";
    this.playerAccount = data;
    this.playerNick = data.nick;
    localStorage.setItem("da_session", JSON.stringify({ role: "player_account", account: data }));
    this.updateBadges();
    await this.openPlayerHub();
  },

  /* ================= PANEL GRACZA (HUB) & LOBBY ONLINE ================= */
  async openPlayerHub() {
    document.getElementById("hub-nick").textContent = this.playerNick || "Gracz";
    this.showView("view-player-hub");
    const avg10 = await this.getLast10LegsAvg(this.playerNick);
    document.getElementById("hub-avg-badge").textContent = `AVG (10 legów): ${avg10}`;
    await this.loadCombinedStats();
  },

  switchHubTab(tab) {
    document.querySelectorAll("#hub-tabs .tab-btn").forEach(b => b.classList.toggle("active", b.dataset.htab === tab));
    ["lobby", "tournaments", "stats"].forEach(t => {
      document.getElementById("hub-tab-" + t).classList.toggle("hidden", t !== tab);
    });
    if (tab === "stats") this.loadCombinedStats();
  },

  async enterTournamentFromHub() {
    const code = document.getElementById("hub-t-code").value.trim();
    const pass = document.getElementById("hub-t-pass").value;
    if (code.length !== 4 || !pass) return alert("Wpisz 4-cyfrowy kod i hasło turnieju.");
    const t = await this.findTournamentByCodePass(code, pass);
    if (!t) return alert("Nie znaleziono turnieju o podanym kodzie i haśle.");
    await this.openTournament(t.id);
  },

  async getLast10LegsAvg(nick) {
    if (!this.isCloud || !nick) return "—";
    const { data } = await this.sb
      .from("player_leg_stats")
      .select("points_scored, darts_thrown")
      .ilike("player_nick", nick)
      .order("created_at", { ascending: false })
      .limit(10);
    if (!data || !data.length) return "—";
    const pts = data.reduce((a, r) => a + (r.points_scored || 0), 0);
    const drt = data.reduce((a, r) => a + (r.darts_thrown || 0), 0);
    return drt ? ((pts / drt) * 3).toFixed(2) : "—";
  },

  async recordLegStats({ nick, accountId = null, sourceType, sourceId = null, turns = [], wonLeg = false }) {
    if (!this.isCloud || !nick || !turns.length) return;
    let pts = 0, darts = 0, c100 = 0, c140 = 0, c180 = 0, highCo = 0, coHits = 0, coAtt = 0;
    turns.forEach(t => {
      const sc = t.scored || 0;
      pts += sc;
      darts += t.darts || 3;
      if (sc === 180) c180++;
      else if (sc >= 140) c140++;
      else if (sc >= 100) c100++;
      if (t.coAttempt) coAtt += t.coAttempt;
      if (t.coHit) {
        coHits += t.coHit;
        if (sc > highCo) highCo = sc;
      }
    });
    await this.sb.from("player_leg_stats").insert({
      player_nick: nick,
      account_id: accountId,
      source_type: sourceType,
      source_id: sourceId,
      points_scored: pts,
      darts_thrown: darts,
      c100, c140, c180,
      high_checkout: highCo,
      co_hits: coHits,
      co_attempts: coAtt,
      won_leg: wonLeg
    });
  },

  async loadCombinedStats() {
    const el = document.getElementById("hub-stats-content");
    if (!this.isCloud || !el) return;
    const { data } = await this.sb
      .from("player_leg_stats")
      .select("*")
      .ilike("player_nick", this.playerNick)
      .order("created_at", { ascending: false });

    const rows = data || [];
    const calc = (subset) => {
      const legs = subset.length;
      const wins = subset.filter(r => r.won_leg).length;
      const pts = subset.reduce((a, r) => a + r.points_scored, 0);
      const drt = subset.reduce((a, r) => a + r.darts_thrown, 0);
      const c100 = subset.reduce((a, r) => a + r.c100, 0);
      const c140 = subset.reduce((a, r) => a + r.c140, 0);
      const c180 = subset.reduce((a, r) => a + r.c180, 0);
      const highCo = Math.max(0, ...subset.map(r => r.high_checkout || 0));
      const coH = subset.reduce((a, r) => a + r.co_hits, 0);
      const coA = subset.reduce((a, r) => a + r.co_attempts, 0);
      return {
        legs, wins,
        avg: drt ? ((pts / drt) * 3).toFixed(2) : "0.00",
        c100, c140, c180,
        highCo: highCo || "—",
        coPct: coA ? `${coH}/${coA} (${Math.round((coH / coA) * 100)}%)` : "—"
      };
    };

    const all = calc(rows);
    const last10 = calc(rows.slice(0, 10));
    const tourn = calc(rows.filter(r => r.source_type === "tournament"));
    const lob = calc(rows.filter(r => r.source_type === "lobby"));

    el.innerHTML = `
      <h3 style="margin-bottom:10px">Statystyki łączne: ${this.playerNick}</h3>
      <div style="overflow-x:auto">
        <table class="data-table">
          <thead>
            <tr><th>Zakres</th><th>Legi (W)</th><th>AVG</th><th>100+</th><th>140+</th><th>180</th><th>High CO</th><th>Double %</th></tr>
          </thead>
          <tbody>
            <tr class="row-me"><td>Wszystkie (Łącznie)</td><td>${all.legs} (${all.wins})</td><td>${all.avg}</td><td>${all.c100}</td><td>${all.c140}</td><td>${all.c180}</td><td>${all.highCo}</td><td>${all.coPct}</td></tr>
            <tr><td>Ostatnie 10 legów</td><td>${last10.legs} (${last10.wins})</td><td>${last10.avg}</td><td>${last10.c100}</td><td>${last10.c140}</td><td>${last10.c180}</td><td>${last10.highCo}</td><td>${last10.coPct}</td></tr>
            <tr><td>Tylko Turnieje</td><td>${tourn.legs} (${tourn.wins})</td><td>${tourn.avg}</td><td>${tourn.c100}</td><td>${tourn.c140}</td><td>${tourn.c180}</td><td>${tourn.highCo}</td><td>${tourn.coPct}</td></tr>
            <tr><td>Tylko Lobby Online</td><td>${lob.legs} (${lob.wins})</td><td>${lob.avg}</td><td>${lob.c100}</td><td>${lob.c140}</td><td>${lob.c180}</td><td>${lob.highCo}</td><td>${lob.coPct}</td></tr>
          </tbody>
        </table>
      </div>`;
  },

  async createLobby() {
    if (!this.isCloud) return alert("Lobby online wymaga połączenia z Supabase.");
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const start_score = parseInt(document.getElementById("lb-start").value, 10);
    const out_mode = document.getElementById("lb-out").value;
    const sets_to_win = Math.max(1, parseInt(document.getElementById("lb-sets").value, 10) || 1);
    const legs_per_set = Math.max(1, parseInt(document.getElementById("lb-legs").value, 10) || 3);

    const { data, error } = await this.sb.from("lobbies").insert({
      code,
      host_nick: this.playerNick,
      host_account_id: this.playerAccount?.id || null,
      start_score, out_mode, sets_to_win, legs_per_set,
      status: "waiting",
      state: { p1_legs: 0, p2_legs: 0, p1_sets: 0, p2_sets: 0, turn: 1, startScore: start_score, p1: [], p2: [] }
    }).select().single();

    if (error) return alert("Błąd tworzenia lobby: " + error.message);
    await this.openLobbyRoom(data);
  },

  async joinLobby() {
    if (!this.isCloud) return alert("Lobby online wymaga połączenia z Supabase.");
    const code = document.getElementById("lb-join-code").value.trim();
    if (code.length !== 6) return alert("Wpisz dokładnie 6-cyfrowy kod lobby.");

    const { data: lobby } = await this.sb.from("lobbies").select("*").eq("code", code).maybeSingle();
    if (!lobby) return alert("Nie znaleziono lobby o takim kodzie.");

    if (lobby.host_nick !== this.playerNick && !lobby.guest_nick) {
      const { data: updated, error } = await this.sb
        .from("lobbies")
        .update({ guest_nick: this.playerNick, guest_account_id: this.playerAccount?.id || null })
        .eq("id", lobby.id)
        .select()
        .single();
      if (error) return alert("Błąd dołączania: " + error.message);
      await this.openLobbyRoom(updated);
    } else {
      await this.openLobbyRoom(lobby);
    }
  },

  async openLobbyRoom(lobby) {
    this.activeLobby = lobby;
    document.getElementById("lr-code").textContent = lobby.code;
    document.getElementById("lr-settings").textContent =
      `${lobby.start_score} ${lobby.out_mode} • Sety do ${lobby.sets_to_win} • Legi do ${lobby.legs_per_set}`;
    document.getElementById("lr-host-name").textContent = lobby.host_nick;
    document.getElementById("lr-guest-name").textContent = lobby.guest_nick || "Oczekiwanie...";
    document.getElementById("lr-host-avg").textContent = `AVG (10): ${await this.getLast10LegsAvg(lobby.host_nick)}`;
    document.getElementById("lr-guest-avg").textContent = lobby.guest_nick
      ? `AVG (10): ${await this.getLast10LegsAvg(lobby.guest_nick)}`
      : "AVG (10): —";

    if (this.lobbySub) this.sb.removeChannel(this.lobbySub);
    this.lobbySub = this.sb.channel("lobby-" + lobby.id)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "lobbies", filter: `id=eq.${lobby.id}` }, (payload) => {
        const next = payload.new;
        this.activeLobby = next;
        document.getElementById("lr-guest-name").textContent = next.guest_nick || "Oczekiwanie...";
        if (next.guest_nick) {
          this.getLast10LegsAvg(next.guest_nick).then(v => {
            const el = document.getElementById("lr-guest-avg");
            if (el) el.textContent = `AVG (10): ${v}`;
          });
        }
        if (next.status === "live") {
          if (!document.getElementById("view-match").classList.contains("active")) {
            this.launchLobbyScoreboard();
          } else if (this.activeMatch && this.activeMatch.isLobby) {
            this.activeMatch.p1_legs = next.state.p1_legs || 0;
            this.activeMatch.p2_legs = next.state.p2_legs || 0;
            this.activeMatch.p1_sets = next.state.p1_sets || 0;
            this.activeMatch.p2_sets = next.state.p2_sets || 0;
            this.activeMatch.current_leg_state = next.state;
            this.renderMatchUI();
          }
        }
      })
      .subscribe();

    this.showView("view-lobby-room");
  },

  async startLobbyMatch() {
    if (!this.activeLobby) return;
    if (!this.activeLobby.guest_nick) return alert("Poczekaj, aż znajomy dołączy za pomocą 6-cyfrowego kodu.");
    await this.sb.from("lobbies").update({ status: "live" }).eq("id", this.activeLobby.id);
    this.launchLobbyScoreboard();
  },

  launchLobbyScoreboard() {
    const l = this.activeLobby;
    this.tournament = {
      id: l.id, name: `Lobby #${l.code}`, start_score: l.start_score,
      out_mode: l.out_mode, sets_to_win: l.sets_to_win, legs_per_set: l.legs_per_set
    };
    this.activeMatch = {
      id: l.id, isLobby: true,
      player1_name: l.host_nick, player2_name: l.guest_nick,
      p1_sets: l.state.p1_sets || 0, p2_sets: l.state.p2_sets || 0,
      p1_legs: l.state.p1_legs || 0, p2_legs: l.state.p2_legs || 0,
      first_thrower: 1,
      current_leg_state: l.state
    };
    this.openMatchScreen();
  },

  leaveLobby() {
    if (this.lobbySub && this.sb) { this.sb.removeChannel(this.lobbySub); this.lobbySub = null; }
    this.activeLobby = null;
    this.openPlayerHub();
  },

  /* ================= AUTH: GOŚĆ / TARCZA ================= */
  async findTournamentByCodePass(code, pass) {
    if (this.isCloud) {
      const { data } = await this.sb.from("tournaments").select("*").eq("code", code).eq("access_password", pass).maybeSingle();
      return data;
    }
    const db = this.localRead();
    return db.tournaments.find(t => t.code === code && t.access_password === pass);
  },

  async playerEnter() {
    const nick = document.getElementById("player-nick").value.trim();
    const code = document.getElementById("player-code").value.trim();
    const pass = document.getElementById("player-pass").value;
    if (!nick || code.length !== 4 || !pass) return alert("Uzupełnij nick, 4-cyfrowy kod i hasło.");
    const t = await this.findTournamentByCodePass(code, pass);
    if (!t) return alert("Nie znaleziono turnieju o podanym kodzie i haśle.");
    this.role = "player"; this.playerNick = nick; this.assignedBoardCode = null;
    this.updateBadges();
    await this.openTournament(t.id);
  },

  async boardLogin() {
    const code = document.getElementById("board-code-t").value.trim();
    const pass = document.getElementById("board-pass").value;
    const bCode = document.getElementById("board-station-code").value.trim().toUpperCase();
    if (code.length !== 4 || !pass || !bCode) return alert("Podaj kod turnieju, hasło i kod tarczy (np. G1-T1).");
    const t = await this.findTournamentByCodePass(code, pass);
    if (!t) return alert("Nie znaleziono turnieju.");
    this.role = "board"; this.assignedBoardCode = bCode;
    this.updateBadges();
    await this.openTournament(t.id);
  },

  /* ================= KREATOR TURNIEJU ================= */
  generateRandomCode() {
    const el = document.getElementById("ct-code");
    if (el) el.value = String(Math.floor(1000 + Math.random() * 9000));
  },

  onFormatChange() {
    const f = document.getElementById("ct-format").value;
    const showG = f === "RR_SE" || f === "RR_SE2";
    document.getElementById("ct-groups-wrap").classList.toggle("hidden", !showG);
    document.getElementById("ct-assign-wrap").classList.toggle("hidden", !showG);
  },

  openCreateTournament() {
    this.generateRandomCode();
    this.onFormatChange();
    this.showView("view-create");
  },

  async loadAdminTournaments() {
    let list = [];
    if (this.isCloud) {
      const { data } = await this.sb.from("tournaments").select("*").order("created_at", { ascending: false });
      list = data || [];
    } else {
      list = this.localRead().tournaments;
    }
    const el = document.getElementById("admin-tournaments-list");
    el.innerHTML = list.length ? list.map(t => `
      <div class="t-card">
        <h3>${t.name}</h3>
        <p class="muted" style="margin:6px 0">Kod: <strong>${t.code}</strong> | Format: <strong>${this.formatLabel(t.format)}</strong></p>
        <p class="muted">${t.start_score} ${t.out_mode} • ${t.sets_to_win > 1 ? `Sets ${t.sets_to_win} / ` : ""}Legs ${t.legs_per_set}</p>
        <button class="btn btn-primary btn-sm" style="margin-top:10px" onclick="app.openTournament('${t.id}')">Otwórz panel turnieju</button>
      </div>
    `).join("") : `<div class="card muted">Brak turniejów. Kliknij „+ Nowy turniej”.</div>`;
    this.showView("view-admin-home");
  },

  formatLabel(f) {
    return {
      SE: "Single Elimination",
      DE: "Double Elimination",
      RR_SE: "Round Robin + SE",
      RR_SE2: "Round Robin + SE ×2 (Main & Plate)"
    }[f] || f;
  },

  async createTournament() {
    const name = document.getElementById("ct-name").value.trim() || "Turniej Darta";
    const scheduled_date = document.getElementById("ct-date")?.value || null;
    const code = document.getElementById("ct-code").value.trim();
    const access_password = document.getElementById("ct-pass").value.trim() || "dart2026";
    const format = document.getElementById("ct-format").value;
    const start_score = parseInt(document.getElementById("ct-start").value);
    const out_mode = document.getElementById("ct-out").value;
    const sets_to_win = Math.max(1, parseInt(document.getElementById("ct-sets").value) || 1);
    const legs_per_set = Math.max(1, parseInt(document.getElementById("ct-legs").value) || 3);
    const group_count = (format === "RR_SE" || format === "RR_SE2") ? Math.max(1, parseInt(document.getElementById("ct-groups").value) || 2) : 1;
    const group_assign_mode = document.getElementById("ct-assign").value;
    const board_count = Math.max(1, parseInt(document.getElementById("ct-boards").value) || 2);

    const rawLines = document.getElementById("ct-players-list").value.split("\n").map(s => s.trim()).filter(Boolean);
    const desiredCount = Math.max(2, parseInt(document.getElementById("ct-players-count").value) || rawLines.length || 8);
    let playersInput = rawLines.length ? rawLines : Array.from({ length: desiredCount }, (_, i) => `Zawodnik ${i + 1}`);

    if (code.length !== 4) return alert("Kod turnieju musi mieć dokładnie 4 cyfry.");

    const tObj = {
      id: this.uid(), owner_id: this.user?.id || null, name, code, access_password,
      format, start_score, out_mode, sets_to_win, legs_per_set,
      player_count: playersInput.length, group_count, group_assign_mode, board_count, scheduled_date, status: "active"
    };

    let players = playersInput.map((line, i) => {
      const [nick, grp] = line.split(":");
      return { id: this.uid(), tournament_id: tObj.id, nick: nick.trim(), group_index: grp ? Math.max(0, parseInt(grp) - 1) : 0, seed: i + 1 };
    });
    if (group_assign_mode === "random" && group_count > 1) {
      const shuffled = [...players].sort(() => Math.random() - 0.5);
      shuffled.forEach((p, idx) => { p.group_index = idx % group_count; });
      players = shuffled;
    } else if (group_assign_mode === "manual" && group_count > 1) {
      players.forEach((p, idx) => { if (!playersInput[idx].includes(":")) p.group_index = idx % group_count; });
    }

    const boards = [];
    for (let i = 0; i < board_count; i++) {
      const gi = (format === "RR_SE" || format === "RR_SE2") ? (i % group_count) : null;
      const gNum = gi !== null ? gi + 1 : null;
      const localIdx = Math.floor(i / (gi !== null ? group_count : 1)) + 1;
      const bCode = gi !== null ? `G${gNum}-T${localIdx}` : `T${i + 1}`;
      boards.push({ id: this.uid(), tournament_id: tObj.id, code: bCode, label: gi !== null ? `Grupa ${gNum} • Tarcza ${localIdx}` : `Tarcza ${i + 1}`, group_index: gi, status: "free", current_match_id: null });
    }

    const matches = this.generateSchedule(tObj, players, boards);

    if (this.isCloud) {
      const r1 = await this.sb.from("tournaments").insert(tObj);
      if (r1.error) return alert("Błąd turnieju: " + r1.error.message);
      const r2 = await this.sb.from("players").insert(players);
      if (r2.error) return alert("Błąd zawodników: " + r2.error.message);
      const r3 = await this.sb.from("boards").insert(boards);
      if (r3.error) return alert("Błąd tarcz: " + r3.error.message);
      if (matches.length) {
        const r4 = await this.sb.from("matches").insert(matches);
        if (r4.error) return alert("Błąd meczów: " + r4.error.message);
      }
    } else {
      const db = this.localRead();
      db.tournaments.push(tObj);
      db.players.push(...players);
      db.boards.push(...boards);
      db.matches.push(...matches);
      this.localWrite(db);
    }
    await this.openTournament(tObj.id);
  },

  generateSchedule(t, players, boards) {
    const matches = [];
    const makeMatch = (stage, group_index, round, order, p1, p2) => {
      const b = boards.find(x => x.group_index === group_index) || boards[order % boards.length] || null;
      return {
        id: this.uid(), tournament_id: t.id, stage, group_index, round, match_order: order,
        player1_id: p1?.id || null, player2_id: p2?.id || null,
        player1_name: p1?.nick || "TBD", player2_name: p2?.nick || "TBD",
        marker_name: null, board_id: b?.id || null, status: "pending",
        p1_sets: 0, p2_sets: 0, p1_legs: 0, p2_legs: 0, first_thrower: 1,
        current_leg_state: {}, winner_slot: null,
        next_match_win_id: null, next_match_win_slot: null,
        next_match_lose_id: null, next_match_lose_slot: null
      };
    };

    const buildSE = (stage, list) => {
      let size = 1; while (size < list.length) size *= 2;
      const rounds = Math.log2(size);
      const grid = [];
      let order = 1;
      for (let r = 1; r <= rounds; r++) {
        const count = size / Math.pow(2, r);
        const rm = [];
        for (let i = 0; i < count; i++) {
          const p1 = r === 1 ? (list[i * 2] || null) : null;
          const p2 = r === 1 ? (list[i * 2 + 1] || null) : null;
          rm.push(makeMatch(stage, null, r, order++, p1, p2));
        }
        grid.push(rm);
      }
      for (let r = 0; r < rounds - 1; r++) {
        for (let i = 0; i < grid[r].length; i++) {
          grid[r][i].next_match_win_id = grid[r + 1][Math.floor(i / 2)].id;
          grid[r][i].next_match_win_slot = (i % 2) + 1;
        }
      }
      grid.flat().forEach(m => matches.push(m));
      return grid;
    };

    if (t.format === "SE") {
      buildSE("main", players);
    } else if (t.format === "DE") {
      const wb = buildSE("main", players);
      const lbCount = Math.max(1, Math.floor(players.length / 2));
      for (let i = 0; i < lbCount; i++) {
        const lm = makeMatch("losers", null, 1, i + 1, null, null);
        matches.push(lm);
        if (wb[0][i * 2]) { wb[0][i * 2].next_match_lose_id = lm.id; wb[0][i * 2].next_match_lose_slot = 1; }
        if (wb[0][i * 2 + 1]) { wb[0][i * 2 + 1].next_match_lose_id = lm.id; wb[0][i * 2 + 1].next_match_lose_slot = 2; }
      }
    } else if (t.format === "RR_SE" || t.format === "RR_SE2") {
      for (let g = 0; g < t.group_count; g++) {
        const gp = players.filter(p => p.group_index === g);
        let ord = 1;
        for (let i = 0; i < gp.length; i++) {
          for (let j = i + 1; j < gp.length; j++) {
            matches.push(makeMatch("group", g, 1, ord++, gp[i], gp[j]));
          }
        }
      }
      const qCount = Math.max(2, t.group_count * 2);
      buildSE("main", Array(qCount).fill(null));
      if (t.format === "RR_SE2") buildSE("plate", Array(qCount).fill(null));
    }
    return matches;
  },

  /* ================= OTWIERANIE TURNIEJU & REALTIME ================= */
  async openTournament(id) {
    if (this.isCloud) {
      const [{ data: t }, { data: b }, { data: p }, { data: m }] = await Promise.all([
        this.sb.from("tournaments").select("*").eq("id", id).single(),
        this.sb.from("boards").select("*").eq("tournament_id", id).order("code"),
        this.sb.from("players").select("*").eq("tournament_id", id),
        this.sb.from("matches").select("*").eq("tournament_id", id).order("stage").order("round").order("match_order")
      ]);
      this.tournament = t; this.boards = b || []; this.players = p || []; this.matches = m || [];
      if (this.realtimeSub) this.sb.removeChannel(this.realtimeSub);
      this.realtimeSub = this.sb.channel("t-" + id)
        .on("postgres_changes", { event: "*", schema: "public", table: "matches", filter: `tournament_id=eq.${id}` }, () => this.refreshTournamentData())
        .on("postgres_changes", { event: "*", schema: "public", table: "boards", filter: `tournament_id=eq.${id}` }, () => this.refreshTournamentData())
        .subscribe();
    } else {
      const db = this.localRead();
      this.tournament = db.tournaments.find(x => x.id === id);
      this.boards = db.boards.filter(x => x.tournament_id === id);
      this.players = db.players.filter(x => x.tournament_id === id);
      this.matches = db.matches.filter(x => x.tournament_id === id);
    }

    document.getElementById("t-title").textContent = this.tournament.name;
    document.getElementById("t-code").textContent = this.tournament.code;
    document.getElementById("t-pass-display").textContent = this.tournament.access_password;
    document.getElementById("t-format-label").textContent = this.formatLabel(this.tournament.format);
    const bm = document.getElementById("t-board-mode-badge");
    if (this.role === "board") {
      bm.textContent = "Stacja: " + this.assignedBoardCode;
      bm.classList.remove("hidden");
    } else bm.classList.add("hidden");

    this.renderTournamentViews();
    this.showView("view-tournament");
  },

  async refreshTournamentData() {
    if (!this.tournament) return;
    if (this.isCloud) {
      const [{ data: b }, { data: m }] = await Promise.all([
        this.sb.from("boards").select("*").eq("tournament_id", this.tournament.id).order("code"),
        this.sb.from("matches").select("*").eq("tournament_id", this.tournament.id).order("stage").order("round").order("match_order")
      ]);
      this.boards = b || []; this.matches = m || [];
      this.renderTournamentViews();
    }
  },

  switchTTab(tab) {
    document.querySelectorAll("#t-tabs .tab-btn").forEach(b => b.classList.toggle("active", b.dataset.ttab === tab));
    ["boards", "groups", "bracket", "matches", "stats"].forEach(t => document.getElementById("ttab-" + t).classList.toggle("hidden", t !== tab));
  },

  renderTournamentViews() {
    this.renderBoards();
    this.renderGroups();
    this.renderBrackets();
    this.renderMatches();
    this.renderTournamentStats();
  },

  renderBoards() {
    const el = document.getElementById("boards-grid");
    el.innerHTML = this.boards.map(b => {
      const liveM = this.matches.find(m => m.id === b.current_match_id && m.status !== "finished");
      const busy = Boolean(liveM);
      return `
        <div class="board-card ${busy ? "busy" : "free"}">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <strong>${b.code}</strong>
            <span class="board-status">${busy ? "ZAJĘTA" : "WOLNA"}</span>
          </div>
          <p class="muted" style="margin:6px 0">${b.label || ""}</p>
          ${busy ? `<p><strong>${liveM.player1_name}</strong> ${liveM.p1_legs}:${liveM.p2_legs} <strong>${liveM.player2_name}</strong></p>
            <button class="btn btn-primary btn-sm" style="margin-top:8px" onclick="app.startMatchFlow('${liveM.id}')">Otwórz mecz</button>` :
            `<p class="muted">Brak trwającego meczu</p>`}
        </div>
      `;
    }).join("");
  },

  getPlayerStatsMap() {
    const map = {};
    this.players.forEach(p => {
      map[p.id] = {
        id: p.id, name: p.nick,
        points: 0, darts: 0,
        c100: 0, c140: 0, c180: 0,
        highCo: 0, coHits: 0, coAttempts: 0
      };
    });
    const addTurns = (pid, turns) => {
      const s = map[pid]; if (!s || !Array.isArray(turns)) return;
      turns.forEach(t => {
        s.points += t.scored || 0;
        s.darts += t.darts || 3;
        if (t.scored === 180) s.c180++;
        else if (t.scored >= 140) s.c140++;
        else if (t.scored >= 100) s.c100++;
        if (t.coAttempt) s.coAttempts += t.coAttempt;
        if (t.coHit) {
          s.coHits += t.coHit;
          if (t.scored > s.highCo) s.highCo = t.scored;
        }
      });
    };
    this.matches.forEach(m => {
      const st = m.current_leg_state || {};
      if (st.p1) addTurns(m.player1_id, st.p1);
      if (st.p2) addTurns(m.player2_id, st.p2);
    });
    return map;
  },

  getMatchAvgForSlot(m, slot) {
    const arr = m.current_leg_state ? (slot === 1 ? m.current_leg_state.p1 : m.current_leg_state.p2) : null;
    if (!arr || !arr.length) return "";
    const pts = arr.reduce((a, b) => a + (b.scored || 0), 0);
    const drt = arr.reduce((a, b) => a + (b.darts || 3), 0);
    return drt ? ((pts / drt) * 3).toFixed(2) : "";
  },

  renderTournamentStats() {
    const el = document.getElementById("tournament-stats-container");
    if (!el) return;
    const map = this.getPlayerStatsMap();
    const rows = Object.values(map).map(s => {
      const avg = s.darts ? ((s.points / s.darts) * 3).toFixed(2) : "0.00";
      const coPct = s.coAttempts ? `${s.coHits}/${s.coAttempts} (${Math.round((s.coHits / s.coAttempts) * 100)}%)` : "—";
      return { ...s, avg: parseFloat(avg), avgStr: avg, coPct };
    }).sort((a, b) => b.avg - a.avg || b.c180 - a.c180);

    const myNick = (this.playerNick || "").trim().toLowerCase();
    el.innerHTML = `
      <div class="group-box">
        <h3>Statystyki turniejowe</h3>
        <div style="overflow-x:auto">
          <table class="data-table">
            <thead>
              <tr>
                <th>Zawodnik</th><th>AVG</th><th>100+</th><th>140+</th><th>180</th><th>High CO</th><th>Double %</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map(r => {
                const isMe = myNick && r.name.trim().toLowerCase() === myNick;
                return `<tr class="${isMe ? "row-me" : ""}">
                  <td>${r.name}</td>
                  <td>${r.avgStr}</td>
                  <td>${r.c100}</td>
                  <td>${r.c140}</td>
                  <td>${r.c180}</td>
                  <td>${r.highCo || "—"}</td>
                  <td>${r.coPct}</td>
                </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>`;
  },

  computeGroupStandings(gIndex) {
    const gp = this.players.filter(p => p.group_index === gIndex);
    const gm = this.matches.filter(m => m.stage === "group" && m.group_index === gIndex && m.status === "finished");
    return gp.map(p => {
      let played = 0, wins = 0, legsFor = 0, legsAg = 0, pts = 0;
      gm.forEach(m => {
        if (m.player1_id === p.id) {
          played++; legsFor += m.p1_legs; legsAg += m.p2_legs;
          if (m.winner_slot === 1) { wins++; pts += 2; }
        } else if (m.player2_id === p.id) {
          played++; legsFor += m.p2_legs; legsAg += m.p1_legs;
          if (m.winner_slot === 2) { wins++; pts += 2; }
        }
      });
      return { name: p.nick, played, wins, legsFor, legsAg, diff: legsFor - legsAg, pts };
    }).sort((a, b) => b.pts - a.pts || b.diff - a.diff || b.legsFor - a.legsFor);
  },

  renderGroups() {
    const el = document.getElementById("groups-container");
    if (this.tournament.format === "SE" || this.tournament.format === "DE") {
      el.innerHTML = `<div class="card muted">Ten turniej jest rozgrywany bez fazy grupowej.</div>`; return;
    }
    let html = "";
    for (let g = 0; g < this.tournament.group_count; g++) {
      const rows = this.computeGroupStandings(g);
      html += `
        <div class="group-box">
          <h3>Grupa ${g + 1}</h3>
          <table class="data-table">
            <thead><tr><th>Zawodnik</th><th>M</th><th>W</th><th>Legi +/-</th><th>Pkt</th></tr></thead>
            <tbody>${rows.map(r => `<tr><td>${r.name}</td><td>${r.played}</td><td>${r.wins}</td><td>${r.legsFor}:${r.legsAg} (${r.diff >= 0 ? "+" : ""}${r.diff})</td><td><strong>${r.pts}</strong></td></tr>`).join("")}</tbody>
          </table>
        </div>`;
    }
    el.innerHTML = html;
  },

  renderBrackets() {
    const el = document.getElementById("bracket-container");
    const stages = [
      { id: "main", title: "Drabinka Główna (Main / Winners)" },
      { id: "losers", title: "Drabinka Przegranych (Losers)" },
      { id: "plate", title: "Drabinka Pocieszenia (Plate / SE #2)" }
    ];
    let html = "";
    stages.forEach(st => {
      const sm = this.matches.filter(m => m.stage === st.id);
      if (!sm.length) return;
      const maxR = Math.max(...sm.map(m => m.round));
      html += `<h3 style="margin:12px 0 8px;color:#93c5fd">${st.title}</h3><div class="bracket-wrap">`;
      for (let r = 1; r <= maxR; r++) {
        const rm = sm.filter(m => m.round === r);
        html += `<div class="bracket-round"><h4>Runda ${r}</h4>${rm.map(m => `
          <div class="b-match" onclick="app.startMatchFlow('${m.id}')">
            <div class="b-row ${m.winner_slot === 1 ? "win" : ""}"><span>${m.player1_name}${this.getMatchAvgForSlot(m, 1) ? `<span class="avg-pill">${this.getMatchAvgForSlot(m, 1)}</span>` : ""}</span><span>${m.p1_legs}</span></div>
            <div class="b-row ${m.winner_slot === 2 ? "win" : ""}"><span>${m.player2_name}${this.getMatchAvgForSlot(m, 2) ? `<span class="avg-pill">${this.getMatchAvgForSlot(m, 2)}</span>` : ""}</span><span>${m.p2_legs}</span></div>
          </div>`).join("")}</div>`;
      }
      html += `</div>`;
    });
    el.innerHTML = html || `<div class="card muted">Brak drabinek.</div>`;
  },

  renderMatches() {
    const el = document.getElementById("matches-container");
    const myBoard = this.role === "board" ? this.boards.find(b => b.code.toUpperCase() === this.assignedBoardCode) : null;
    const list = myBoard ? this.matches.filter(m => m.board_id === myBoard.id) : this.matches;
    el.innerHTML = list.map(m => {
      const b = this.boards.find(x => x.id === m.board_id);
      return `
        <div class="match-list-item">
          <div>
            <span class="badge">${m.stage === "group" ? `Grupa ${m.group_index + 1}` : m.stage.toUpperCase()}</span>
            <span class="badge">${b ? b.code : "Bez tarczy"}</span>
            <div style="margin-top:6px;font-weight:700">${m.player1_name} vs ${m.player2_name} (${m.p1_legs}:${m.p2_legs})</div>
            <div class="muted">Marker: ${m.marker_name || "nieprzypisany"} • Status: ${m.status}</div>
          </div>
          <div class="btn-row">
            ${this.role === "admin" ? `<select style="width:auto" onchange="app.assignBoardToMatch('${m.id}', this.value)">
              ${this.boards.map(bo => `<option value="${bo.id}" ${bo.id === m.board_id ? "selected" : ""}>${bo.code}</option>`).join("")}
            </select>` : ""}
            <button class="btn btn-primary btn-sm" onclick="app.startMatchFlow('${m.id}')">${m.status === "finished" ? "Zobacz" : "Otwórz mecz"}</button>
          </div>
        </div>`;
    }).join("") || `<div class="card muted">Brak meczów do wyświetlenia.</div>`;
  },

  async assignBoardToMatch(matchId, boardId) {
    const m = this.matches.find(x => x.id === matchId);
    if (!m) return;
    m.board_id = boardId;
    await this.saveMatch(m);
    this.renderTournamentViews();
  },

  /* ================= MARKER -> BULL-OFF -> MECZ ================= */
  startMatchFlow(matchId) {
    const m = this.matches.find(x => x.id === matchId);
    if (!m) return;
    if (m.player1_name === "TBD" || m.player2_name === "TBD") return alert("Ten mecz czeka jeszcze na wyłonienie zawodników.");
    this.activeMatch = m;

    if (m.status === "pending" && !m.marker_name) {
      document.getElementById("ms-match-info").textContent = `${m.player1_name} vs ${m.player2_name}`;
      document.getElementById("ms-select").innerHTML = `<option value="">-- wybierz zawodnika --</option>` +
        this.players.map(p => `<option value="${p.nick}">${p.nick}</option>`).join("");
      document.getElementById("ms-custom").value = "";
      this.showView("view-marker-select");
    } else if (m.status === "pending" || m.status === "bull") {
      this.openBullScreen();
    } else {
      this.openMatchScreen();
    }
  },

  async confirmMarker() {
    const name = document.getElementById("ms-custom").value.trim() || document.getElementById("ms-select").value;
    if (!name) return alert("Wybierz lub wpisz imię markera przed rozpoczęciem meczu.");
    this.activeMatch.marker_name = name;
    this.activeMatch.status = "bull";
    await this.saveMatch(this.activeMatch);
    this.openBullScreen();
  },

  openBullScreen() {
    document.getElementById("bull-p1-name").textContent = this.activeMatch.player1_name;
    document.getElementById("bull-p2-name").textContent = this.activeMatch.player2_name;
    this.showView("view-bull");
  },

  bullTie() { alert("Remis! Zawodnicy rzucają do bulla jeszcze raz."); },

  async selectBullWinner(winnerSlot) {
    this.activeMatch.first_thrower = winnerSlot;
    this.activeMatch.status = "live";
    this.activeMatch.current_leg_state = this.newLegState(winnerSlot);
    if (this.activeMatch.board_id) {
      const b = this.boards.find(x => x.id === this.activeMatch.board_id);
      if (b) { b.status = "busy"; b.current_match_id = this.activeMatch.id; await this.saveBoard(b); }
    }
    await this.saveMatch(this.activeMatch);
    this.openMatchScreen();
  },

  newLegState(starter) {
    return {
      startScore: this.tournament.start_score,
      turn: starter,
      p1: [],
      p2: []
    };
  },

  openMatchScreen() {
    if (!this.activeMatch.current_leg_state || !this.activeMatch.current_leg_state.p1) {
      this.activeMatch.current_leg_state = this.newLegState(this.activeMatch.first_thrower || 1);
    }
    this.sumBuf = ""; this.dartBuf = ""; this.currentDarts = [];
    this.applyInputModeUI();
    this.renderMatchUI();
    this.showView("view-match");
  },

  exitMatchScreen() {
    if (this.activeMatch && this.activeMatch.isLobby) {
      this.activeMatch = null;
      this.leaveLobby();
      return;
    }
    this.renderTournamentViews();
    this.showView("view-tournament");
  },

  /* ================= LICZNIK 501 ================= */
  getRem(playerNum) {
    const st = this.activeMatch.current_leg_state;
    const arr = playerNum === 1 ? st.p1 : st.p2;
    return arr.length ? arr[arr.length - 1].rem : st.startScore;
  },

  getAvg(playerNum) {
    const st = this.activeMatch.current_leg_state;
    const arr = playerNum === 1 ? st.p1 : st.p2;
    if (!arr.length) return "0.00";
    const total = arr.reduce((a, b) => a + b.scored, 0);
    const darts = arr.reduce((a, b) => a + (b.darts || 3), 0);
    return ((total / darts) * 3).toFixed(2);
  },

  renderMatchUI() {
    const m = this.activeMatch;
    const st = m.current_leg_state;
    document.getElementById("m-p1-name").textContent = m.player1_name;
    document.getElementById("m-p2-name").textContent = m.player2_name;
    document.getElementById("m-legs-score").textContent = `${m.p1_legs} - ${m.p2_legs}`;
    const setsEl = document.getElementById("m-sets-score");
    if (this.tournament.sets_to_win > 1) {
      setsEl.classList.remove("hidden");
      setsEl.textContent = `S: ${m.p1_sets} - ${m.p2_sets}`;
    } else setsEl.classList.add("hidden");

    document.getElementById("m-dot-1").classList.toggle("on", st.turn === 1);
    document.getElementById("m-dot-2").classList.toggle("on", st.turn === 2);
    document.getElementById("m-big-1").classList.toggle("active", st.turn === 1);
    document.getElementById("m-big-2").classList.toggle("active", st.turn === 2);

    const r1 = this.getRem(1), r2 = this.getRem(2);
    document.getElementById("m-rem-1").textContent = r1;
    document.getElementById("m-rem-2").textContent = r2;
    document.getElementById("m-avg-1").textContent = "AVG: " + this.getAvg(1);
    document.getElementById("m-avg-2").textContent = "AVG: " + this.getAvg(2);
    document.getElementById("m-co-1").textContent = CHECKOUTS[r1] || "";
    document.getElementById("m-co-2").textContent = CHECKOUTS[r2] || "";

    const rows = Math.max(st.p1.length, st.p2.length) + 1;
    let html = `<div class="h-row"><div class="h-cell"></div><div class="h-cell">${st.startScore}</div><div class="h-cell h-mid"></div><div class="h-cell"></div><div class="h-cell">${st.startScore}</div></div>`;
    for (let i = 0; i < rows; i++) {
      const a = st.p1[i], b = st.p2[i];
      const act1 = (st.turn === 1 && i === st.p1.length);
      const act2 = (st.turn === 2 && i === st.p2.length);
      html += `
        <div class="h-row">
          <div class="h-cell ${a ? "editable" : ""} ${act1 ? "active-input" : ""}" ${a ? `onclick="app.editHistoryScore(1, ${i})"` : ""}>${a ? a.scored : (act1 ? (this.getPreviewShort() || "…") : "")}</div>
          <div class="h-cell">${a ? a.rem : ""}</div>
          <div class="h-cell h-mid">${(i + 1) * 3}</div>
          <div class="h-cell ${b ? "editable" : ""} ${act2 ? "active-input" : ""}" ${b ? `onclick="app.editHistoryScore(2, ${i})"` : ""}>${b ? b.scored : (act2 ? (this.getPreviewShort() || "…") : "")}</div>
          <div class="h-cell">${b ? b.rem : ""}</div>
        </div>`;
    }
    const h = document.getElementById("m-history");
    h.innerHTML = html;
    h.scrollTop = h.scrollHeight;
    this.updatePreviewBar();
  },

  getPreviewShort() {
    if (this.inputMode === "sum") return this.sumBuf;
    return this.currentDarts.reduce((a, d) => a + d.val, 0) || "";
  },

  updatePreviewBar() {
    const el = document.getElementById("m-preview-text");
    if (this.inputMode === "sum") {
      el.textContent = this.sumBuf ? `Wpisano: ${this.sumBuf}` : "Tryb: Suma 3 lotek (0–180)";
    } else if (this.inputMode === "dart") {
      const chips = this.currentDarts.map(d => d.val).join(" + ");
      el.textContent = `Lotki: [${chips || "-"}]  Wpisujesz: ${this.dartBuf || "..."}`;
    } else {
      const chips = this.currentDarts.map(d => d.label).join(" + ");
      el.textContent = `Modyfikator: ${this.tdMod} | Lotki: [${chips || "-"}]`;
    }
  },

  /* Tryb 1: Suma */
  kbNum(n) { if (this.sumBuf.length < 3) { this.sumBuf += n; this.renderMatchUI(); } },
  kbBackspace() {
    if (this.sumBuf.length > 0) {
      this.sumBuf = this.sumBuf.slice(0, -1);
      this.renderMatchUI();
    } else {
      this.undoTurn();
    }
  },
  kbEnter() {
    if (!this.sumBuf) return;
    const val = parseInt(this.sumBuf, 10);
    if (isNaN(val) || val < 0 || val > 180) return alert("Wynik musi być z przedziału 0–180.");
    this.sumBuf = "";
    this.commitScore(val, 3);
  },

  /* Tryb 2: Każda lotka osobno */
  kbDartNum(n) { if (this.dartBuf.length < 2) { this.dartBuf += n; this.updatePreviewBar(); } },
  kbDartBackspace() {
    if (this.dartBuf) this.dartBuf = this.dartBuf.slice(0, -1);
    else this.currentDarts.pop();
    this.renderMatchUI();
  },
  kbDartAdd() {
    if (!this.dartBuf) {
      if (this.currentDarts.length) this.tdCommitTurn();
      return;
    }
    const v = parseInt(this.dartBuf, 10);
    if (v > 60) return alert("Pojedyncza lotka nie może mieć więcej niż 60.");
    this.dartBuf = "";
    this.currentDarts.push({ label: String(v), val: v });
    if (this.currentDarts.length === 3) this.tdCommitTurn();
    else this.renderMatchUI();
  },

  /* Tryb 3: Triple / Double */
  setTdMod(mod) {
    this.tdMod = this.tdMod === mod ? "S" : mod;
    document.getElementById("td-btn-t").classList.toggle("active", this.tdMod === "T");
    document.getElementById("td-btn-d").classList.toggle("active", this.tdMod === "D");
    this.updatePreviewBar();
  },
  tdHit(num) {
    if (this.currentDarts.length >= 3) return;
    let mult = 1, prefix = "";
    if (num >= 1 && num <= 20) {
      if (this.tdMod === "T") { mult = 3; prefix = "T"; }
      else if (this.tdMod === "D") { mult = 2; prefix = "D"; }
    }
    this.currentDarts.push({ label: prefix + num, val: num * mult });
    this.tdMod = "S";
    document.getElementById("td-btn-t").classList.remove("active");
    document.getElementById("td-btn-d").classList.remove("active");
    if (this.currentDarts.length === 3) this.tdCommitTurn();
    else this.renderMatchUI();
  },
  tdUndoDart() { this.currentDarts.pop(); this.renderMatchUI(); },
  tdCommitTurn() {
    if (!this.currentDarts.length) return;
    const sum = this.currentDarts.reduce((a, d) => a + d.val, 0);
    const cnt = this.currentDarts.length;
    this.currentDarts = [];
    this.commitScore(sum, cnt);
  },

  handlePhysicalKey(e) {
    if (!document.getElementById("modal-checkout").classList.contains("hidden")) {
      if (["1", "2", "3"].includes(e.key)) {
        e.preventDefault();
        this.finishCheckoutWithDarts(parseInt(e.key, 10));
      }
      return;
    }
    if (!document.getElementById("view-match").classList.contains("active")) return;
    if (this.inputMode === "sum") {
      if (e.key >= "0" && e.key <= "9") this.kbNum(e.key);
      else if (e.key === "Backspace") this.kbBackspace();
      else if (e.key === "Enter") { e.preventDefault(); this.kbEnter(); }
    }
  },

  isDoubleAttemptScore(rem) {
    return (rem >= 2 && rem <= 40 && rem % 2 === 0) || rem === 50;
  },

  async commitScore(scored, dartsUsed, forceDartsCount = null, skipModal = false) {
    const m = this.activeMatch;
    const st = m.current_leg_state;
    const p = st.turn;
    const rem = this.getRem(p);
    let newRem = rem - scored;

    if (newRem < 0 || (this.tournament.out_mode === "DO" && newRem === 1)) {
      scored = 0; newRem = rem;
    }

    if (newRem === 0 && !skipModal && forceDartsCount === null && this.inputMode === "sum") {
      this._pendingCheckout = { scored, rem, player: p };
      document.getElementById("co-modal-info").textContent =
        `${p === 1 ? m.player1_name : m.player2_name} schodzi z ${rem} pkt.`;
      document.getElementById("modal-checkout").classList.remove("hidden");
      return;
    }

    const used = forceDartsCount !== null ? forceDartsCount : dartsUsed;
    const isAttempt = this.isDoubleAttemptScore(rem);
    const isHit = (newRem === 0 && scored > 0);

    (p === 1 ? st.p1 : st.p2).push({
      scored,
      rem: newRem,
      darts: used,
      coAttempt: isAttempt ? (isHit ? 1 : (rem <= 40 || rem === 50 ? used : 1)) : 0,
      coHit: isHit ? 1 : 0
    });

    if (newRem === 0) {
      // Zapis statystyk ukończonego lega do tabeli player_leg_stats (turnieje + lobby)
      const srcType = m.isLobby ? "lobby" : "tournament";
      await this.recordLegStats({ nick: m.player1_name, sourceType: srcType, sourceId: m.id, turns: st.p1, wonLeg: p === 1 });
      await this.recordLegStats({ nick: m.player2_name, sourceType: srcType, sourceId: m.id, turns: st.p2, wonLeg: p === 2 });

      if (p === 1) m.p1_legs++; else m.p2_legs++;
      const legsToWin = this.tournament.legs_per_set;
      if (m.p1_legs >= legsToWin || m.p2_legs >= legsToWin) {
        if (m.p1_legs >= legsToWin) m.p1_sets++; else m.p2_sets++;
        if (m.p1_sets >= this.tournament.sets_to_win || m.p2_sets >= this.tournament.sets_to_win) {
          await this.finishMatch(m.p1_sets >= this.tournament.sets_to_win ? 1 : 2);
          return;
        }
        m.p1_legs = 0; m.p2_legs = 0;
      }
      const nextStarter = (m.p1_legs + m.p2_legs) % 2 === 0 ? m.first_thrower : (m.first_thrower === 1 ? 2 : 1);
      m.current_leg_state = this.newLegState(nextStarter);
    } else {
      st.turn = p === 1 ? 2 : 1;
      const nextRem = this.getRem(st.turn);
      if (this.inputMode === "sum" && nextRem <= 40 && nextRem > 0) {
        this.inputMode = "dart";
        this.applyInputModeUI();
      }
    }

    await this.saveMatch(m);
    this.renderMatchUI();
  },

  async finishCheckoutWithDarts(dartsCount) {
    const pending = this._pendingCheckout;
    if (!pending) return;
    this._pendingCheckout = null;
    document.getElementById("modal-checkout").classList.add("hidden");
    await this.commitScore(pending.scored, dartsCount, dartsCount, true);
  },

  async editHistoryScore(playerNum, idx) {
    const st = this.activeMatch.current_leg_state;
    const arr = playerNum === 1 ? st.p1 : st.p2;
    if (!arr[idx]) return;
    const raw = prompt(`Edytuj wynik kolejki #${idx + 1} (obecnie ${arr[idx].scored}):`, arr[idx].scored);
    if (raw === null) return;
    const newVal = parseInt(raw, 10);
    if (isNaN(newVal) || newVal < 0 || newVal > 180) return alert("Podaj liczbę od 0 do 180.");
    arr[idx].scored = newVal;
    let runningRem = idx === 0 ? st.startScore : arr[idx - 1].rem;
    for (let k = idx; k < arr.length; k++) {
      const next = runningRem - arr[k].scored;
      if (next < 0 || (this.tournament.out_mode === "DO" && next === 1)) {
        arr[k].scored = 0;
        arr[k].rem = runningRem;
      } else {
        arr[k].rem = next;
        runningRem = next;
      }
    }
    await this.saveMatch(this.activeMatch);
    this.renderMatchUI();
  },

  async undoTurn() {
    const st = this.activeMatch.current_leg_state;
    const prev = st.turn === 1 ? 2 : 1;
    const arr = prev === 1 ? st.p1 : st.p2;
    if (!arr.length) return;
    arr.pop();
    st.turn = prev;
    await this.saveMatch(this.activeMatch);
    this.renderMatchUI();
  },

  async finishMatch(winnerSlot) {
    const m = this.activeMatch;
    const wName = winnerSlot === 1 ? m.player1_name : m.player2_name;

    if (m.isLobby) {
      if (this.isCloud) {
        await this.sb.from("lobbies").update({
          status: "finished",
          winner_nick: wName,
          state: { ...m.current_leg_state, p1_legs: m.p1_legs, p2_legs: m.p2_legs, p1_sets: m.p1_sets, p2_sets: m.p2_sets }
        }).eq("id", m.id);
      }
      alert(`Koniec meczu w lobby! Wygrywa ${wName}.`);
      this.exitMatchScreen();
      return;
    }

    m.winner_slot = winnerSlot;
    m.status = "finished";

    if (m.board_id) {
      const b = this.boards.find(x => x.id === m.board_id);
      if (b) { b.status = "free"; b.current_match_id = null; await this.saveBoard(b); }
    }

    const wId = winnerSlot === 1 ? m.player1_id : m.player2_id;
    const lId = winnerSlot === 1 ? m.player2_id : m.player1_id;
    const lName = winnerSlot === 1 ? m.player2_name : m.player1_name;

    if (m.next_match_win_id) {
      const nm = this.matches.find(x => x.id === m.next_match_win_id);
      if (nm) {
        if (m.next_match_win_slot === 1) { nm.player1_id = wId; nm.player1_name = wName; }
        else { nm.player2_id = wId; nm.player2_name = wName; }
        await this.saveMatch(nm);
      }
    }
    if (m.next_match_lose_id) {
      const lm = this.matches.find(x => x.id === m.next_match_lose_id);
      if (lm) {
        if (m.next_match_lose_slot === 1) { lm.player1_id = lId; lm.player1_name = lName; }
        else { lm.player2_id = lId; lm.player2_name = lName; }
        await this.saveMatch(lm);
      }
    }

    await this.saveMatch(m);
    alert(`Koniec meczu! Wygrywa ${wName}.`);
    this.exitMatchScreen();
  },

  /* ================= USTAWIENIA & STATYSTYKI ================= */
  openMatchSettings() {
    document.querySelectorAll(".mode-opt").forEach(b => b.classList.toggle("active", b.dataset.mode === this.inputMode));
    document.getElementById("modal-settings").classList.remove("hidden");
  },
  setInputMode(mode) {
    this.inputMode = mode;
    localStorage.setItem("da_input_mode", mode);
    this.sumBuf = ""; this.dartBuf = ""; this.currentDarts = [];
    this.applyInputModeUI();
    this.closeModal("modal-settings");
    this.renderMatchUI();
  },
  applyInputModeUI() {
    document.getElementById("kb-mode-sum").classList.toggle("hidden", this.inputMode !== "sum");
    document.getElementById("kb-mode-dart").classList.toggle("hidden", this.inputMode !== "dart");
    document.getElementById("kb-mode-td").classList.toggle("hidden", this.inputMode !== "td");
    document.getElementById("m-mode-label").textContent = { sum: "Suma", dart: "1 lotka", td: "T/D" }[this.inputMode];
  },
  openMatchStats() {
    const m = this.activeMatch;
    document.getElementById("stats-content").innerHTML = `
      <table class="data-table">
        <thead><tr><th>Statystyka</th><th>${m.player1_name}</th><th>${m.player2_name}</th></tr></thead>
        <tbody>
          <tr><td>Średnia (3-dart)</td><td>${this.getAvg(1)}</td><td>${this.getAvg(2)}</td></tr>
          <tr><td>Pozostało</td><td>${this.getRem(1)}</td><td>${this.getRem(2)}</td></tr>
          <tr><td>Legi</td><td>${m.p1_legs}</td><td>${m.p2_legs}</td></tr>
        </tbody>
      </table>`;
    document.getElementById("modal-stats").classList.remove("hidden");
  },
  closeModal(id) { document.getElementById(id).classList.add("hidden"); },

  /* ================= ZAPIS DO BAZY ================= */
  async saveMatch(m) {
    if (m.isLobby) {
      if (this.isCloud) {
        await this.sb.from("lobbies").update({
          state: {
            ...m.current_leg_state,
            p1_legs: m.p1_legs, p2_legs: m.p2_legs,
            p1_sets: m.p1_sets, p2_sets: m.p2_sets
          }
        }).eq("id", m.id);
      }
      return;
    }
    if (this.isCloud) await this.sb.from("matches").update(m).eq("id", m.id);
    else {
      const db = this.localRead();
      const idx = db.matches.findIndex(x => x.id === m.id);
      if (idx !== -1) db.matches[idx] = m;
      this.localWrite(db);
    }
  },
  async saveBoard(b) {
    if (this.isCloud) await this.sb.from("boards").update(b).eq("id", b.id);
    else {
      const db = this.localRead();
      const idx = db.boards.findIndex(x => x.id === b.id);
      if (idx !== -1) db.boards[idx] = b;
      this.localWrite(db);
    }
  }
};

window.addEventListener("DOMContentLoaded", () => app.init());
