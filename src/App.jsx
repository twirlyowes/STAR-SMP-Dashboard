import { useEffect, useState } from "react";
import { io } from "socket.io-client";
import { Activity, ArrowUpRight, CalendarDays, ChevronRight, Clock3, Crown, Flame, Gamepad2, Moon, ShieldCheck, Sun, Swords, Users, Wifi, Search, BarChart3, UserRound, Trophy, MessageCircle } from "lucide-react";

const DISCORD_INVITE = "https://discord.gg/YeKFR6MXxA";

const initial = {
  server: { name: "STAR SMP", status: "unknown", online: 0, maxPlayers: 0, uptime: null },
  activity: [],
  message: "The server feed is waiting for the Paper plugin connection."
};

function Stat({ icon: Icon, label, value, note }) {
  return <article className="stat-card">
    <div className="stat-top"><span className="stat-icon"><Icon size={17}/></span><span className="stat-note">{note}</span></div>
    <div className="stat-value">{value}</div><div className="stat-label">{label}</div>
  </article>;
}

// Turns seconds into a short label such as "45s", "12m", or "3h 20m".
function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  if (total < 60) return total + "s";
  if (total < 3600) return Math.floor(total / 60) + "m";
  return Math.floor(total / 3600) + "h " + Math.floor((total % 3600) / 60) + "m";
}

export default function App() {
  const [data, setData] = useState(initial);
  const [theme, setTheme] = useState(() => localStorage.getItem("star-theme") || "dark");
  const [connected, setConnected] = useState(false);
  const [players, setPlayers] = useState([]);
  const [analytics, setAnalytics] = useState([]);
  const [playerSearch, setPlayerSearch] = useState("");
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [activityFilter, setActivityFilter] = useState("all");
  const [leaderboardMetric, setLeaderboardMetric] = useState("kills");
  const [leaderboard, setLeaderboard] = useState([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("star-theme", theme);
  }, [theme]);

  useEffect(() => {
    let active = true;
    const refresh = () => fetch("/api/public/overview")
      .then(response => { if (!response.ok) throw new Error("Overview unavailable"); return response.json(); })
      .then(value => { if (active) setData(value); })
      .catch(() => {});
    refresh();
    const loadPhaseThree = () => Promise.all([fetch("/api/public/players").then(r => r.ok ? r.json() : { players: [] }), fetch("/api/public/analytics").then(r => r.ok ? r.json() : { days: [] })]).then(([p, a]) => { if (active) { setPlayers(p.players || []); setAnalytics(a.days || []); } }).catch(() => {});
    loadPhaseThree();
    const socket = io({ transports: ["websocket", "polling"] });
    socket.on("connect", () => setConnected(true));
    socket.on("disconnect", () => setConnected(false));
    socket.on("dashboard:status", status => {
      if (active) setData(current => ({ ...current, server: { ...current.server, ...status } }));
    });
    socket.on("dashboard:player-updated", () => loadPhaseThree());
    socket.on("dashboard:activity", event => {
      if (active) setData(current => ({ ...current, activity: [event, ...(current.activity || [])].slice(0, 20) }));
    });
    const timer = setInterval(refresh, 60000);
    return () => {
      active = false;
      clearInterval(timer);
      socket.disconnect();
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLeaderboardLoading(true);
    fetch(`/api/public/leaderboard?metric=${leaderboardMetric}`)
      .then(response => response.ok ? response.json() : { players: [] })
      .then(result => { if (active) setLeaderboard(result.players || []); })
      .catch(() => { if (active) setLeaderboard([]); })
      .finally(() => { if (active) setLeaderboardLoading(false); });
    return () => { active = false; };
  }, [leaderboardMetric]);

  const selectPlayer = async player => {
    setSelectedPlayer(player);
    setProfileLoading(true);
    try {
      const response = await fetch(`/api/public/players/${encodeURIComponent(player.id)}`);
      if (response.ok) {
        const result = await response.json();
        if (result.player) setSelectedPlayer(result.player);
      }
    } catch {
      // Keep the directory summary visible if the profile request fails.
    } finally {
      setProfileLoading(false);
    }
  };
  const visibleActivity = (data.activity || []).filter(event => activityFilter === "all" || event.type === activityFilter);

  // Heatmap: one row per day, one cell per UTC hour, shaded by how many events happened then.
  const heatMax = Math.max(1, ...analytics.flatMap(day => Object.values(day.hours || {}).map(Number)));

  const online = data.server?.online ?? 0;
  const max = data.server?.maxPlayers ?? 0;
  const isOnline = data.server?.status === "online";
  const uptime = Number(data.server?.uptime);
  const uptimeLabel = Number.isFinite(uptime) && uptime > 0
    ? uptime >= 86400 ? `${Math.floor(uptime / 86400)}d ${Math.floor((uptime % 86400) / 3600)}h`
      : uptime >= 3600 ? `${Math.floor(uptime / 3600)}h ${Math.floor((uptime % 3600) / 60)}m`
      : `${Math.floor(uptime / 60)}m`
    : "—";

  return <main className="shell">
    <div className="world-backdrop" aria-hidden="true"><span className="world-sun"/><span className="world-moon"/><span className="world-cloud cloud-one"/><span className="world-cloud cloud-two"/><span className="world-stars"/><span className="terrain terrain-far"/><span className="terrain terrain-mid"/><span className="terrain terrain-near"/><span className="pixel-tree tree-one"/><span className="pixel-tree tree-two"/><span className="pixel-tree tree-three"/><span className="block-float block-one"/><span className="block-float block-two"/><span className="block-float block-three"/></div>
    <nav className="topbar">
      <a className="brand" href="/"><span className="brand-mark"><Crown size={19}/></span><span>STAR<span className="brand-light"> SMP</span></span></a>
      <div className="nav-right"><span className="live-label"><i className={isOnline ? "pulse good" : "pulse"} />{isOnline ? "SERVER ONLINE" : "AWAITING SERVER"}</span><button className="theme-button" aria-label="Toggle theme" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? <Sun size={17}/> : <Moon size={17}/>}</button><a className="admin-link" href={DISCORD_INVITE} target="_blank" rel="noopener noreferrer">Discord <MessageCircle size={14}/></a><a className="admin-link" href="/admin">Admin <ArrowUpRight size={14}/></a></div>
    </nav>

    <section className="hero">
      <div className="hero-copy"><div className="eyebrow"><span/> YOUR WORLD. YOUR STORY.</div><h1>Every moment<br/> <em>counts.</em></h1><p>Keep up with the world of STAR SMP. See who's online, catch the latest activity, and follow the stories being made on the server.</p><div className="hero-actions"><a className="primary-button" href="#activity">Explore activity <ChevronRight size={16}/></a><span className="crossplay"><Gamepad2 size={16}/> JAVA + BEDROCK</span></div></div>
      <div className="hero-art"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="star-core"><Crown size={52}/><span>STAR</span></div><span className="spark spark-a">✦</span><span className="spark spark-b">✧</span><span className="spark spark-c">✦</span><div className="art-caption"><span>EST. IN YOUR WORLD</span><b>THE ADVENTURE CONTINUES</b></div></div>
    </section>

    <section className="section-block">
      <div className="section-heading"><div><div className="eyebrow">AT A GLANCE</div><h2>The server, <em>right now.</em></h2></div><span className="updated"><span className="tiny-dot"/> LIVE OVERVIEW</span></div>
      <div className="stats-grid">
        <Stat icon={Users} label="Players online" value={max ? `${online} / ${max}` : String(online)} note={isOnline ? "LIVE" : "WAITING"}/>
        <Stat icon={Activity} label="Server status" value={isOnline ? "Online" : "Pending"} note="STATUS"/>
        <Stat icon={Clock3} label="Server uptime" value={uptimeLabel} note="UPTIME"/>
        <Stat icon={Wifi} label="Connection" value={connected ? "Live" : "Standby"} note="FEED"/>
      </div>
    </section>


    <section className="section-block">
      <div className="section-heading"><div><div className="eyebrow">THE PEOPLE BEHIND THE WORLD</div><h2>Player <em>directory.</em></h2></div><span className="activity-count"><Users size={15}/> {players.length} TRACKED</span></div>
      <div className="directory-tools"><Search size={16}/><input aria-label="Search players" placeholder="Search players..." value={playerSearch} onChange={event => setPlayerSearch(event.target.value)}/></div>
      <div className="player-grid">{players.filter(player => (player.name || "").toLowerCase().includes(playerSearch.toLowerCase())).slice(0, 12).map(player => <button className={"player-card" + (selectedPlayer?.id === player.id ? " selected" : "")} key={player.id} onClick={() => selectPlayer(player)}><span className="player-avatar"><UserRound size={19}/></span><span className="player-card-copy"><b>{player.name}</b><small>Last seen {player.lastSeen ? new Date(player.lastSeen).toLocaleDateString() : "recently"}</small></span><ChevronRight size={16}/></button>)}
      {!players.length && <div className="directory-empty">Player profiles will appear after the Paper server starts sending events.</div>}</div>
      {selectedPlayer && <div className="profile-panel"><div><span className="eyebrow">PLAYER PROFILE</span><h3>{selectedPlayer.name}</h3>{profileLoading && <small>Loading full profile…</small>}<small>First seen {selectedPlayer.firstSeen ? new Date(selectedPlayer.firstSeen).toLocaleDateString() : "—"}</small></div><div className="profile-stats"><span><b>{selectedPlayer.joins || 0}</b> joins</span><span><b>{selectedPlayer.leaves || 0}</b> leaves</span><span><b>{selectedPlayer.kills || 0}</b> kills</span><span><b>{selectedPlayer.deaths || 0}</b> deaths</span><span><b>{selectedPlayer.advancements || 0}</b> advancements</span></div><div className="session-stats"><span><b>{formatDuration(selectedPlayer.totalPlaytimeSeconds)}</b> total playtime</span><span><b>{selectedPlayer.sessions ? formatDuration(Math.round((selectedPlayer.totalPlaytimeSeconds || 0) / selectedPlayer.sessions)) : "—"}</b> average session</span><span><b>{selectedPlayer.lastSessionSeconds != null ? formatDuration(selectedPlayer.lastSessionSeconds) : "—"}</b> last session</span></div><button className="close-profile" onClick={() => setSelectedPlayer(null)}>Close</button></div>}
    </section>

    <section className="section-block">
      <div className="section-heading"><div><div className="eyebrow">THE HALL OF FAME</div><h2>Player <em>leaderboards.</em></h2></div><span className="activity-count"><Trophy size={15}/> TOP 10</span></div>
      <div className="leaderboard-tabs">{[{id:"kills",label:"Kills"},{id:"totalPlaytimeSeconds",label:"Playtime"},{id:"joins",label:"Joins"},{id:"advancements",label:"Advancements"}].map(item => <button key={item.id} className={leaderboardMetric === item.id ? "active" : ""} onClick={() => setLeaderboardMetric(item.id)}>{item.label}</button>)}</div>
      <div className="leaderboard-list">{leaderboardLoading ? <div className="directory-empty">Loading leaderboard…</div> : leaderboard.length ? leaderboard.map((player,index) => <div className="leaderboard-row" key={player.id}><span className="leaderboard-rank">{String(index+1).padStart(2,"0")}</span><span className="leaderboard-name">{player.name}{player.online && <i/>}</span><b>{leaderboardMetric === "totalPlaytimeSeconds" ? Math.floor(player.score/3600)+"h "+Math.floor((player.score%3600)/60)+"m" : player.score.toLocaleString()}</b></div>) : <div className="directory-empty">Leaderboard stats will appear as players become active.</div>}</div>
    </section>

    <section className="section-block">
      <div className="section-heading"><div><div className="eyebrow">THE LAST TWO WEEKS</div><h2>World <em>analytics.</em></h2></div><span className="activity-count"><BarChart3 size={15}/> DAILY ACTIVITY</span></div>
      <div className="analytics-panel">{analytics.length ? <div className="analytics-bars">{analytics.map(day => { const total = (day.joins || 0) + (day.leaves || 0) + (day.deaths || 0) + (day.kills || 0) + (day.advancements || 0); const peak = Math.max(1, ...analytics.map(item => (item.joins || 0) + (item.leaves || 0) + (item.deaths || 0) + (item.kills || 0) + (item.advancements || 0))); return <div className="analytics-day" key={day.date}><div className="bar-track"><span style={{height: Math.max(4, total / peak * 100) + "%"}}/></div><b>{total}</b><small>{new Date(day.date + "T00:00:00").toLocaleDateString(undefined, {weekday:"short"})}</small></div>; })}</div> : <div className="directory-empty">Daily activity analytics will populate as players join, leave, and interact.</div>}</div>
    </section>

    <section className="section-block">
      <div className="section-heading"><div><div className="eyebrow">WHEN THE WORLD IS BUSY</div><h2>Activity <em>heatmap.</em></h2></div><span className="activity-count"><Clock3 size={15}/> UTC HOURS</span></div>
      <div className="analytics-panel">{analytics.length ? <div className="heatmap">
        <div className="heat-row heat-header"><small/>{[...Array(24)].map((_, h) => <span key={h}>{h % 3 === 0 ? String(h).padStart(2, "0") : ""}</span>)}</div>
        {analytics.map(day => <div className="heat-row" key={day.date}><small>{new Date(day.date + "T00:00:00").toLocaleDateString(undefined, {weekday:"short"})}</small>{[...Array(24)].map((_, h) => { const key = String(h).padStart(2, "0"); const count = Number(day.hours?.[key] || 0); return <span key={h} className="heat-cell" title={`${day.date} ${key}:00 UTC — ${count} events`} style={{ opacity: count ? 0.25 + 0.75 * (count / heatMax) : 0.08 }}/>; })}</div>)}
      </div> : <div className="directory-empty">The heatmap fills in as players join, leave, and interact.</div>}</div>
    </section>

    <section className="section-block activity-section" id="activity">
      <div className="section-heading"><div><div className="eyebrow">FRESH FROM THE WORLD</div><h2>Recent <em>activity.</em></h2></div><span className="activity-count"><Activity size={15}/> LIVE FEED</span></div>
      <div className="activity-filters" aria-label="Filter activity">{["all", "join", "leave", "death", "kill", "advancement"].map(filter => <button key={filter} className={activityFilter === filter ? "active" : ""} onClick={() => setActivityFilter(filter)}>{filter === "all" ? "All events" : filter}</button>)}</div><div className="activity-panel"><div className="panel-head"><span>SERVER TIMELINE</span><span>{visibleActivity.length} EVENTS</span></div>{visibleActivity.length ? visibleActivity.map((event, i) => <div className="activity-row" key={event.id || i}><span className="event-icon"><Activity size={16}/></span><div className="event-copy"><b>{event.title || event.type}</b><span>{event.description || event.player || "Server activity"}</span></div><time>{event.time ? new Date(event.time).toLocaleString() : "Recently"}</time></div>) : <div className="empty-state"><div className="empty-icon"><CalendarDays size={22}/></div><b>The next chapter starts here.</b><p>{data.message || "No events match this filter yet."}</p></div>}</div>
    </section>

    <footer><a className="brand footer-brand" href="#"><span className="brand-mark"><Crown size={16}/></span><span>STAR<span className="brand-light"> SMP</span></span></a><span>MADE FOR THE STORIES WE CREATE.</span><a href={DISCORD_INVITE} target="_blank" rel="noopener noreferrer" className="footer-admin"><MessageCircle size={14}/> JOIN DISCORD</a><a href="/admin" className="footer-admin"><ShieldCheck size={14}/> ADMIN ACCESS</a></footer>
  </main>;
}
