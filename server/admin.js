import { createHash, createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { FieldValue } from "firebase-admin/firestore";
import { rateLimit } from "express-rate-limit";
const scrypt = promisify(scryptCallback);
const COOKIE = "star_admin";
const SESSION_SECONDS = 8 * 60 * 60;
const sign = value => createHmac("sha256", process.env.ADMIN_SESSION_SECRET || "").update(value).digest("hex");
function safeEqual(a, b) { const x=Buffer.from(String(a)); const y=Buffer.from(String(b)); return x.length===y.length && timingSafeEqual(x,y); }
async function verifyHashedPassword(password, encoded) {
  const [scheme,salt,hash] = String(encoded || "").split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const derived = await scrypt(password, salt, 64);
  return safeEqual(derived.toString("hex"), hash);
}
// Uses ADMIN_PASSWORD (plain text) when set; otherwise falls back to the scrypt hash in ADMIN_PASSWORD_HASH.
async function verifyPassword(password) {
  if (process.env.ADMIN_PASSWORD) return safeEqual(password, process.env.ADMIN_PASSWORD);
  return verifyHashedPassword(password, process.env.ADMIN_PASSWORD_HASH);
}
function hasPasswordConfigured() {
  return Boolean(process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD_HASH);
}
// ADMIN_USERNAMES is a comma-separated list, e.g. "alice,bob". ADMIN_USERNAME still works for a single admin.
function allowedUsernames() {
  const list = process.env.ADMIN_USERNAMES || process.env.ADMIN_USERNAME || "";
  return list.split(",").map(name => name.trim()).filter(Boolean);
}
// Same hash the plugin ingest uses to identify a player, so notes line up with profiles.
function playerIdFor(name) {
  return createHash("sha256").update(name.trim().toLowerCase()).digest("hex");
}
function issueSession(username) {
  const payload = Buffer.from(JSON.stringify({ username, exp: Date.now()+SESSION_SECONDS*1000, nonce: randomBytes(12).toString("hex") })).toString("base64url");
  return payload+"."+sign(payload);
}
function readSession(req) {
  const token=req.cookies?.[COOKIE]; if(!token || !process.env.ADMIN_SESSION_SECRET) return null;
  const [payload,signature]=token.split("."); if(!payload || !signature || !safeEqual(sign(payload),signature)) return null;
  try { const session=JSON.parse(Buffer.from(payload,"base64url").toString()); return session.exp>Date.now()?session:null; } catch { return null; }
}
export function registerAdminRoutes(app, { db }) {
  const secure = process.env.NODE_ENV === "production";
  const cookieOptions = { httpOnly:true, secure, sameSite:"strict", path:"/", maxAge:SESSION_SECONDS*1000 };
  const requireAdmin=(req,res,next)=>{ const session=readSession(req); if(!session) return res.status(401).json({error:"Admin login required."}); req.admin=session; next(); };
  const publicDoc=()=>db.collection("starSmp").doc("public");
  app.post("/api/admin/login", rateLimit({windowMs:15*60*1000,limit:8,standardHeaders:"draft-8",legacyHeaders:false}), async (req,res)=>{
    const username=String(req.body?.username||""); const password=String(req.body?.password||"");
    const usernames=allowedUsernames();
    if(!usernames.length || !hasPasswordConfigured() || !process.env.ADMIN_SESSION_SECRET) return res.status(503).json({error:"Admin credentials are not configured in Render."});
    const matchedUsername=usernames.find(name=>safeEqual(name,username));
    if(username.length>80 || password.length>256 || !matchedUsername || !(await verifyPassword(password))) return res.status(401).json({error:"Incorrect username or password."});
    res.cookie(COOKIE,issueSession(matchedUsername),cookieOptions); res.json({ok:true,username:matchedUsername});
  });
  app.post("/api/admin/logout",(req,res)=>{res.clearCookie(COOKIE,{...cookieOptions,maxAge:undefined});res.json({ok:true});});
  app.get("/api/admin/me",requireAdmin,(req,res)=>res.json({authenticated:true,username:req.admin.username}));
  app.get("/api/admin/overview",requireAdmin,async(_req,res)=>{
    if(!db) return res.status(503).json({error:"Firestore is not configured."});
    try {
      const [server,players,activity,days]=await Promise.all([
        publicDoc().get(),
        publicDoc().collection("players").get(),
        publicDoc().collection("activity").orderBy("createdAt","desc").limit(100).get(),
        publicDoc().collection("dailyStats").orderBy("date","desc").limit(14).get()
      ]);
      const p=players.docs.map(d=>d.data());
      res.json({server:server.exists?server.data():{},players:p.length,online:p.filter(x=>x.online).length,activity:activity.docs.map(d=>({id:d.id,...d.data(),createdAt:d.data().createdAt?.toDate?.()?.toISOString()||null})),days:days.docs.map(d=>({date:d.id,...d.data(),activePlayers:Array.isArray(d.data().activePlayers)?d.data().activePlayers.length:0})).reverse()});
    } catch(error) { console.error("Admin overview failed:",error.message);res.status(500).json({error:"Could not load admin overview."}); }
  });
  app.get("/api/admin/settings",requireAdmin,async(_req,res)=>{
    if(!db) return res.status(503).json({error:"Firestore is not configured."});
    const snap=await db.collection("starSmp").doc("settings").get();
    res.json({settings:snap.exists?snap.data():{publicStatus:true,publicPlayers:true,publicActivity:true,publicLeaderboards:true}});
  });
  app.patch("/api/admin/settings",requireAdmin,async(req,res)=>{
    if(!db) return res.status(503).json({error:"Firestore is not configured."});
    const allowed=["publicStatus","publicPlayers","publicActivity","publicLeaderboards"];
    const update={}; for(const key of allowed) if(typeof req.body?.[key]==="boolean") update[key]=req.body[key];
    if(!Object.keys(update).length) return res.status(400).json({error:"No valid settings supplied."});
    await db.collection("starSmp").doc("settings").set({...update,updatedAt:FieldValue.serverTimestamp()},{merge:true});
    await publicDoc().collection("audit").add({action:"settings-changed",changes:update,admin:req.admin.username,createdAt:FieldValue.serverTimestamp()});
    res.json({ok:true,settings:update});
  });
  app.get("/api/admin/audit",requireAdmin,async(_req,res)=>{
    if(!db) return res.status(503).json({error:"Firestore is not configured."});
    try {
      const snap=await publicDoc().collection("audit").orderBy("createdAt","desc").limit(50).get();
      res.json({records:snap.docs.map(d=>({id:d.id,...d.data(),createdAt:d.data().createdAt?.toDate?.()?.toISOString()||null}))});
    } catch(error) { console.error("Audit list failed:",error.message);res.status(500).json({error:"Could not load audit log."}); }
  });
  app.post("/api/admin/moderation",requireAdmin,async(req,res)=>{
    if(!db) return res.status(503).json({error:"Firestore is not configured."});
    const {player,action,reason=""}=req.body||{};
    if(typeof player!=="string"||!player.trim()||player.length>32||!["note","warn","kick","ban","unban"].includes(action)||typeof reason!=="string"||reason.length>240) return res.status(400).json({error:"Invalid moderation record."});
    const record={player:player.trim(),action,reason,admin:req.admin.username,createdAt:FieldValue.serverTimestamp()};
    const ref=await publicDoc().collection("moderation").add(record);
    res.status(201).json({ok:true,id:ref.id});
  });
  app.get("/api/admin/moderation",requireAdmin,async(_req,res)=>{
    if(!db) return res.status(503).json({error:"Firestore is not configured."});
    try {
      const snap=await publicDoc().collection("moderation").orderBy("createdAt","desc").limit(50).get();
      res.json({records:snap.docs.map(d=>({id:d.id,...d.data(),createdAt:d.data().createdAt?.toDate?.()?.toISOString()||null}))});
    } catch(error) { console.error("Moderation list failed:",error.message);res.status(500).json({error:"Could not load moderation log."}); }
  });
  // Private staff notes, stored under each player's profile but never returned by the public player endpoints.
  app.get("/api/admin/notes",requireAdmin,async(req,res)=>{
    if(!db) return res.status(503).json({error:"Firestore is not configured."});
    const name=String(req.query.player||"").trim();
    if(!name||name.length>32) return res.status(400).json({error:"Enter a player name."});
    try {
      const snap=await publicDoc().collection("players").doc(playerIdFor(name)).collection("staffNotes").orderBy("createdAt","desc").limit(50).get();
      res.json({player:name,notes:snap.docs.map(d=>({id:d.id,...d.data(),createdAt:d.data().createdAt?.toDate?.()?.toISOString()||null}))});
    } catch(error) { console.error("Notes read failed:",error.message);res.status(500).json({error:"Could not load notes."}); }
  });
  app.post("/api/admin/notes",requireAdmin,async(req,res)=>{
    if(!db) return res.status(503).json({error:"Firestore is not configured."});
    const {player,note}=req.body||{};
    if(typeof player!=="string"||!player.trim()||player.length>32||typeof note!=="string"||!note.trim()||note.length>500) return res.status(400).json({error:"Invalid note."});
    const ref=await publicDoc().collection("players").doc(playerIdFor(player)).collection("staffNotes").add({note:note.trim(),admin:req.admin.username,createdAt:FieldValue.serverTimestamp()});
    res.status(201).json({ok:true,id:ref.id});
  });
}
