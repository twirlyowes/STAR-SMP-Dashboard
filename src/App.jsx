import { useEffect, useState } from "react";
import { io } from "socket.io-client";
import { Activity, ArrowUpRight, CalendarDays, ChevronRight, Clock3, Crown, Flame, Gamepad2, Moon, ShieldCheck, Sun, Swords, Users, Wifi } from "lucide-react";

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

export default function App() {
  const [data, setData] = useState(initial);
  const [theme, setTheme] = useState(() => localStorage.getItem("star-theme") || "dark");
  const [connected, setConnected] = useState(false);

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
    const socket = io({ transports: ["websocket", "polling"] });
    socket.on("connect", () => setConnected(true));
    socket.on("disconnect", () => setConnected(false));
    socket.on("dashboard:status", status => {
      if (active) setData(current => ({ ...current, server: { ...current.server, ...status } }));
    });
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
    <nav className="topbar">
      <a className="brand" href="/"><span className="brand-mark"><Crown size={19}/></span><span>STAR<span className="brand-light"> SMP</span></span></a>
      <div className="nav-right"><span className="live-label"><i className={isOnline ? "pulse good" : "pulse"} />{isOnline ? "SERVER ONLINE" : "AWAITING SERVER"}</span><button className="theme-button" aria-label="Toggle theme" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? <Sun size={17}/> : <Moon size={17}/>}</button><a className="admin-link" href="/admin">Admin <ArrowUpRight size={14}/></a></div>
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

    <section className="section-block activity-section" id="activity">
      <div className="section-heading"><div><div className="eyebrow">FRESH FROM THE WORLD</div><h2>Recent <em>activity.</em></h2></div><span className="activity-count"><Activity size={15}/> LIVE FEED</span></div>
      <div className="activity-panel"><div className="panel-head"><span>SERVER TIMELINE</span><span>LATEST EVENTS</span></div>{data.activity?.length ? data.activity.map((event, i) => <div className="activity-row" key={event.id || i}><span className="event-icon"><Activity size={16}/></span><div className="event-copy"><b>{event.title || event.type}</b><span>{event.description || event.player || "Server activity"}</span></div><time>{event.time ? new Date(event.time).toLocaleString() : "Recently"}</time></div>) : <div className="empty-state"><div className="empty-icon"><CalendarDays size={22}/></div><b>The next chapter starts here.</b><p>{data.message || "Recent player activity will appear here once the server is connected."}</p></div>}</div>
    </section>

    <footer><a className="brand footer-brand" href="#"><span className="brand-mark"><Crown size={16}/></span><span>STAR<span className="brand-light"> SMP</span></span></a><span>MADE FOR THE STORIES WE CREATE.</span><a href="/admin" className="footer-admin"><ShieldCheck size={14}/> ADMIN ACCESS</a></footer>
  </main>;
}
