require("dotenv").config();
const express = require("express");
const crypto = require("crypto");
const Database = require("better-sqlite3");
const path = require("path");

const app = express();
const db = new Database("nexus-v2.db");
const PORT = process.env.PORT || 3000;
const BOT_TOKEN = process.env.BOT_TOKEN || "";
const OWNER_ID = String(process.env.OWNER_TELEGRAM_ID || "");

app.use(express.json({limit:"1mb"}));
app.use(express.static(path.join(__dirname,"public")));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS staff (
 telegram_id TEXT PRIMARY KEY,
 display_name TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'admin',
 active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS teams (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 tag TEXT NOT NULL DEFAULT '',
 country TEXT NOT NULL DEFAULT '',
 logo TEXT NOT NULL DEFAULT '',
 coach TEXT NOT NULL DEFAULT '',
 budget INTEGER NOT NULL DEFAULT 0,
 division TEXT NOT NULL DEFAULT 'NEXUS League',
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS players (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
 nickname TEXT NOT NULL,
 real_name TEXT NOT NULL DEFAULT '',
 role TEXT NOT NULL DEFAULT 'Rifler',
 rating REAL NOT NULL DEFAULT 1.00,
 country TEXT NOT NULL DEFAULT '',
 price INTEGER NOT NULL DEFAULT 0,
 kills INTEGER NOT NULL DEFAULT 0,
 deaths INTEGER NOT NULL DEFAULT 0,
 assists INTEGER NOT NULL DEFAULT 0,
 maps_played INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS seasons (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'active',
 start_date TEXT DEFAULT CURRENT_TIMESTAMP,
 end_date TEXT
);
CREATE TABLE IF NOT EXISTS matches (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 season_id INTEGER REFERENCES seasons(id),
 team1_id INTEGER NOT NULL REFERENCES teams(id),
 team2_id INTEGER NOT NULL REFERENCES teams(id),
 score1 INTEGER NOT NULL DEFAULT 0,
 score2 INTEGER NOT NULL DEFAULT 0,
 format TEXT NOT NULL DEFAULT 'BO3',
 map TEXT NOT NULL DEFAULT 'TBD',
 status TEXT NOT NULL DEFAULT 'upcoming',
 mvp TEXT NOT NULL DEFAULT '',
 played_at TEXT,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS news (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 title TEXT NOT NULL,
 body TEXT NOT NULL DEFAULT '',
 category TEXT NOT NULL DEFAULT 'NEWS',
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS transfers (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 player_id INTEGER NOT NULL REFERENCES players(id),
 from_team INTEGER REFERENCES teams(id),
 to_team INTEGER REFERENCES teams(id),
 fee INTEGER NOT NULL DEFAULT 0,
 kind TEXT NOT NULL DEFAULT 'transfer',
 note TEXT NOT NULL DEFAULT '',
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS audit_log (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 actor TEXT NOT NULL,
 action TEXT NOT NULL,
 details TEXT NOT NULL DEFAULT '',
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`);

const seed = db.prepare("SELECT COUNT(*) n FROM teams").get().n;
if (!seed) {
 const insert = db.prepare("INSERT INTO teams(name,tag,country,budget,division) VALUES(?,?,?,?,?)");
 const rows = [
  ["NAVI","NAVI","Ukraine",600000,"NEXUS League"],["FaZe Clan","FaZe","International",600000,"NEXUS League"],
  ["Vitality","VIT","France",600000,"NEXUS League"],["MOUZ","MOUZ","Germany",600000,"NEXUS League"],
  ["Nemiga","NEM","Belarus",600000,"NEXUS League"],["Spirit","TS","Russia",600000,"NEXUS League"],
  ["G2 Esports","G2","International",600000,"NEXUS League"],["The MongolZ","MGLZ","Mongolia",600000,"NEXUS League"]
 ];
 db.transaction(()=>rows.forEach(r=>insert.run(...r)))();
}
if (OWNER_ID) db.prepare("INSERT OR IGNORE INTO staff(telegram_id,display_name,role) VALUES(?,?,?)").run(OWNER_ID,"League Owner","owner");
if (!db.prepare("SELECT COUNT(*) n FROM seasons").get().n) db.prepare("INSERT INTO seasons(name,status) VALUES('NEXUS V2 Season 1','active')").run();

function verifyTelegram(initData) {
 if (!BOT_TOKEN) return {ok:false,reason:"Telegram authentication is not configured"};
 if (!initData) return {ok:false,reason:"Missing Telegram initData"};
 const p=new URLSearchParams(initData), hash=p.get("hash");
 if(!hash) return {ok:false,reason:"Missing signature"};
 p.delete("hash");
 const check=[...p.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${k}=${v}`).join("\n");
 const secret=crypto.createHmac("sha256","WebAppData").update(BOT_TOKEN).digest();
 const calc=crypto.createHmac("sha256",secret).update(check).digest("hex");
 const a=Buffer.from(calc,"hex"),b=Buffer.from(hash,"hex");
 if(a.length!==b.length||!crypto.timingSafeEqual(a,b)) return {ok:false,reason:"Invalid Telegram signature"};
 let user={}; try{user=JSON.parse(p.get("user")||"{}")}catch{}
 return {ok:true,user};
}
function auth(req,res,next) {
 if(!BOT_TOKEN) { req.user={id:Number(OWNER_ID||1),first_name:"Preview Owner"}; req.access="owner"; return next(); }
 const v=verifyTelegram(req.headers["x-telegram-init-data"]);
 if(!v.ok) return res.status(401).json({error:v.reason});
 req.user=v.user;
 const member=db.prepare("SELECT role FROM staff WHERE telegram_id=? AND active=1").get(String(v.user.id));
 req.access=String(v.user.id)===OWNER_ID?"owner":(member?.role||"viewer");
 next();
}
function requireStaff(req,res,next){ if(!["owner","admin","editor"].includes(req.access)) return res.status(403).json({error:"Staff permission required"}); next(); }
function requireOwner(req,res,next){ if(req.access!=="owner") return res.status(403).json({error:"Owner permission required"}); next(); }
function log(req,action,details=""){db.prepare("INSERT INTO audit_log(actor,action,details) VALUES(?,?,?)").run(String(req.user.id),action,details);}
app.use("/api",auth);

app.get("/api/me",(req,res)=>res.json({user:req.user,access:req.access,preview:!BOT_TOKEN}));
app.get("/api/dashboard",(req,res)=>{
 const teams=db.prepare("SELECT * FROM teams ORDER BY name").all();
 const matches=db.prepare(`SELECT m.*,a.name team1,b.name team2 FROM matches m JOIN teams a ON a.id=m.team1_id JOIN teams b ON b.id=m.team2_id ORDER BY CASE m.status WHEN 'live' THEN 0 WHEN 'upcoming' THEN 1 ELSE 2 END,m.id DESC LIMIT 12`).all();
 const news=db.prepare("SELECT * FROM news ORDER BY id DESC LIMIT 6").all();
 const playerCount=db.prepare("SELECT COUNT(*) n FROM players").get().n;
 const activeSeason=db.prepare("SELECT * FROM seasons WHERE status='active' ORDER BY id DESC LIMIT 1").get();
 res.json({teams,matches,news,playerCount,activeSeason});
});
app.get("/api/teams",(req,res)=>res.json(db.prepare("SELECT t.*,COUNT(p.id) player_count FROM teams t LEFT JOIN players p ON p.team_id=t.id GROUP BY t.id ORDER BY t.name").all()));
app.post("/api/teams",requireStaff,(req,res)=>{
 const {name,tag="",country="",logo="",coach="",budget=0,division="NEXUS League"}=req.body;
 if(!name?.trim())return res.status(400).json({error:"Team name required"});
 const r=db.prepare("INSERT INTO teams(name,tag,country,logo,coach,budget,division) VALUES(?,?,?,?,?,?,?)").run(name.trim(),tag,country,logo,coach,+budget||0,division);
 log(req,"team.create",name);res.json(db.prepare("SELECT * FROM teams WHERE id=?").get(r.lastInsertRowid));
});
app.put("/api/teams/:id",requireStaff,(req,res)=>{
 const {name,tag="",country="",logo="",coach="",budget=0,division="NEXUS League"}=req.body;
 if(!name?.trim())return res.status(400).json({error:"Team name required"});
 db.prepare("UPDATE teams SET name=?,tag=?,country=?,logo=?,coach=?,budget=?,division=? WHERE id=?").run(name.trim(),tag,country,logo,coach,+budget||0,division,req.params.id);
 log(req,"team.update",name);res.json({ok:true});
});
app.delete("/api/teams/:id",requireOwner,(req,res)=>{db.prepare("DELETE FROM players WHERE team_id=?").run(req.params.id);db.prepare("DELETE FROM teams WHERE id=?").run(req.params.id);log(req,"team.delete",req.params.id);res.json({ok:true})});

app.get("/api/players",(req,res)=>res.json(db.prepare("SELECT p.*,t.name team_name,t.tag team_tag FROM players p LEFT JOIN teams t ON t.id=p.team_id ORDER BY p.rating DESC,p.nickname").all()));
app.post("/api/players",requireStaff,(req,res)=>{
 const {team_id=null,nickname,real_name="",role="Rifler",rating=1,country="",price=0}=req.body;
 if(!nickname?.trim())return res.status(400).json({error:"Nickname required"});
 const r=db.prepare("INSERT INTO players(team_id,nickname,real_name,role,rating,country,price) VALUES(?,?,?,?,?,?,?)").run(team_id||null,nickname.trim(),real_name,role,+rating||1,country,+price||0);
 log(req,"player.create",nickname);res.json({id:r.lastInsertRowid});
});
app.put("/api/players/:id",requireStaff,(req,res)=>{
 const {team_id=null,nickname,real_name="",role="Rifler",rating=1,country="",price=0,kills=0,deaths=0,assists=0,maps_played=0}=req.body;
 if(!nickname?.trim())return res.status(400).json({error:"Nickname required"});
 db.prepare("UPDATE players SET team_id=?,nickname=?,real_name=?,role=?,rating=?,country=?,price=?,kills=?,deaths=?,assists=?,maps_played=? WHERE id=?").run(team_id||null,nickname.trim(),real_name,role,+rating||1,country,+price||0,+kills||0,+deaths||0,+assists||0,+maps_played||0,req.params.id);
 log(req,"player.update",nickname);res.json({ok:true});
});
app.delete("/api/players/:id",requireOwner,(req,res)=>{db.prepare("DELETE FROM players WHERE id=?").run(req.params.id);log(req,"player.delete",req.params.id);res.json({ok:true})});

app.get("/api/matches",(req,res)=>res.json(db.prepare("SELECT m.*,a.name team1,b.name team2 FROM matches m JOIN teams a ON a.id=m.team1_id JOIN teams b ON b.id=m.team2_id ORDER BY m.id DESC").all()));
app.post("/api/matches",requireStaff,(req,res)=>{
 const {team1_id,team2_id,format="BO3",map="TBD"}=req.body;
 if(!team1_id||!team2_id||+team1_id===+team2_id)return res.status(400).json({error:"Choose two different teams"});
 const season=db.prepare("SELECT id FROM seasons WHERE status='active' ORDER BY id DESC LIMIT 1").get();
 const r=db.prepare("INSERT INTO matches(season_id,team1_id,team2_id,format,map) VALUES(?,?,?,?,?)").run(season?.id||null,team1_id,team2_id,format,map);
 log(req,"match.create",`${team1_id} vs ${team2_id}`);res.json({id:r.lastInsertRowid});
});
app.post("/api/matches/:id/simulate",requireStaff,(req,res)=>{
 const m=db.prepare("SELECT * FROM matches WHERE id=?").get(req.params.id);if(!m)return res.status(404).json({error:"Match not found"});
 const n=m.format==="BO5"?3:m.format==="BO1"?1:2;let a=0,b=0;while(a<n&&b<n){if(Math.random()<.5)a++;else b++}
 const map=m.format==="BO1"?["Mirage","Inferno","Nuke","Ancient","Anubis","Dust2","Vertigo"][Math.floor(Math.random()*7)]:m.map;
 db.prepare("UPDATE matches SET score1=?,score2=?,map=?,status='finished',played_at=CURRENT_TIMESTAMP WHERE id=?").run(a,b,map,m.id);
 log(req,"match.simulate",`#${m.id} ${a}:${b}`);res.json(db.prepare("SELECT m.*,a.name team1,b.name team2 FROM matches m JOIN teams a ON a.id=m.team1_id JOIN teams b ON b.id=m.team2_id WHERE m.id=?").get(m.id));
});
app.put("/api/matches/:id",requireStaff,(req,res)=>{
 const {score1=0,score2=0,status="finished",map="TBD",mvp=""}=req.body;
 db.prepare("UPDATE matches SET score1=?,score2=?,status=?,map=?,mvp=?,played_at=CASE WHEN ?='finished' THEN CURRENT_TIMESTAMP ELSE played_at END WHERE id=?").run(+score1||0,+score2||0,status,map,mvp,status,req.params.id);
 log(req,"match.update",`#${req.params.id}`);res.json({ok:true});
});
app.delete("/api/matches/:id",requireOwner,(req,res)=>{db.prepare("DELETE FROM matches WHERE id=?").run(req.params.id);log(req,"match.delete",req.params.id);res.json({ok:true})});

app.post("/api/news",requireStaff,(req,res)=>{
 const {title,body="",category="NEWS"}=req.body;if(!title?.trim())return res.status(400).json({error:"Title required"});
 const r=db.prepare("INSERT INTO news(title,body,category) VALUES(?,?,?)").run(title.trim(),body,category);log(req,"news.create",title);res.json({id:r.lastInsertRowid});
});
app.delete("/api/news/:id",requireStaff,(req,res)=>{db.prepare("DELETE FROM news WHERE id=?").run(req.params.id);log(req,"news.delete",req.params.id);res.json({ok:true})});

app.post("/api/transfers",requireStaff,(req,res)=>{
 const {player_id,to_team,fee=0,kind="transfer",note=""}=req.body;
 const p=db.prepare("SELECT * FROM players WHERE id=?").get(player_id);if(!p)return res.status(404).json({error:"Player not found"});
 const from=p.team_id;
 const destination=to_team?db.prepare("SELECT * FROM teams WHERE id=?").get(to_team):null;
 if(to_team&&!destination)return res.status(400).json({error:"Destination team not found"});
 const amount=Math.max(0,+fee||0);
 const tx=db.transaction(()=>{
   if(from)db.prepare("UPDATE teams SET budget=budget+? WHERE id=?").run(amount,from);
   if(destination)db.prepare("UPDATE teams SET budget=budget-? WHERE id=?").run(amount,destination.id);
   db.prepare("UPDATE players SET team_id=? WHERE id=?").run(to_team||null,player_id);
   db.prepare("INSERT INTO transfers(player_id,from_team,to_team,fee,kind,note) VALUES(?,?,?,?,?,?)").run(player_id,from,to_team||null,amount,kind,note);
 });
 tx();log(req,"transfer.create",`${p.nickname}: ${amount}`);res.json({ok:true});
});
app.get("/api/transfers",(req,res)=>res.json(db.prepare(`SELECT tr.*,p.nickname,a.name from_team_name,b.name to_team_name FROM transfers tr JOIN players p ON p.id=tr.player_id LEFT JOIN teams a ON a.id=tr.from_team LEFT JOIN teams b ON b.id=tr.to_team ORDER BY tr.id DESC LIMIT 50`).all()));

app.get("/api/seasons",(req,res)=>res.json(db.prepare("SELECT * FROM seasons ORDER BY id DESC").all()));
app.post("/api/seasons",requireOwner,(req,res)=>{
 const {name}=req.body;if(!name?.trim())return res.status(400).json({error:"Season name required"});
 db.prepare("UPDATE seasons SET status='archived',end_date=CURRENT_TIMESTAMP WHERE status='active'").run();
 const r=db.prepare("INSERT INTO seasons(name,status) VALUES(?,'active')").run(name.trim());log(req,"season.create",name);res.json({id:r.lastInsertRowid});
});
app.get("/api/ranking",(req,res)=>{
 const rows=db.prepare(`SELECT t.id,t.name,t.tag,t.division,
 SUM(CASE WHEN m.status='finished' AND ((m.team1_id=t.id AND m.score1>m.score2) OR (m.team2_id=t.id AND m.score2>m.score1)) THEN 1 ELSE 0 END) wins,
 SUM(CASE WHEN m.status='finished' AND ((m.team1_id=t.id AND m.score1<m.score2) OR (m.team2_id=t.id AND m.score2<m.score1)) THEN 1 ELSE 0 END) losses
 FROM teams t LEFT JOIN matches m ON (m.team1_id=t.id OR m.team2_id=t.id) GROUP BY t.id`).all();
 rows.forEach(r=>r.points=r.wins*3);
 rows.sort((a,b)=>b.points-a.points||b.wins-a.wins||a.name.localeCompare(b.name));res.json(rows);
});
app.get("/api/staff",requireOwner,(req,res)=>res.json(db.prepare("SELECT * FROM staff ORDER BY role,display_name").all()));
app.post("/api/staff",requireOwner,(req,res)=>{
 const {telegram_id,display_name,role="editor"}=req.body;
 if(!telegram_id||!display_name?.trim()||!["admin","editor"].includes(role))return res.status(400).json({error:"Provide Telegram ID, name and role admin/editor"});
 db.prepare("INSERT INTO staff(telegram_id,display_name,role,active) VALUES(?,?,?,1) ON CONFLICT(telegram_id) DO UPDATE SET display_name=excluded.display_name,role=excluded.role,active=1").run(String(telegram_id),display_name.trim(),role);
 log(req,"staff.add",`${telegram_id}:${role}`);res.json({ok:true});
});
app.delete("/api/staff/:id",requireOwner,(req,res)=>{db.prepare("DELETE FROM staff WHERE telegram_id=?").run(req.params.id);log(req,"staff.remove",req.params.id);res.json({ok:true})});
app.get("/api/audit",requireOwner,(req,res)=>res.json(db.prepare("SELECT * FROM audit_log ORDER BY id DESC LIMIT 60").all()));
app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
app.listen(PORT,()=>console.log(`NEXUS V2 running on http://localhost:${PORT}`));
