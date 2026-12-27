// ZeroLock mechanic post. Block types: see src/components/ArticleBlocks.jsx

export default {
    id: 'telemetry-pipeline',
    description: 'A live telemetry pipeline: an Unreal subsystem that aggregates every hit, heal, kill and FPS sample, a Cloudflare Worker API, a SQLite database and a Chart.js dashboard.',
    title: 'Building a Live Telemetry Pipeline for a Multiplayer Shooter',
    subtitle: 'From a single hit in Unreal to a chart in the browser, on a $0 Cloudflare backend.',
    date: '2026-11-23',
    readTime: '14 min read',
    tags: ['Unreal Engine 5', 'C++', 'Telemetry', 'Cloudflare Workers', 'SQLite', 'GAS'],
    media: ['/assets/videos/ZeroLock/Telemetry.mp4'],
    blocks: [
      { type: 'p', text: 'Balancing a hero shooter on gut feel only gets you so far. After a few playtests with friends I kept asking the same questions: which ability is actually getting kills, is Pocket out-damaging everyone, why did that match feel like a stomp? So I built a telemetry pipeline for **ZeroLock** that records every match and puts the answers on a dashboard I can open from anywhere.' },
      { type: 'p', text: 'Every match now records who picked which hero, every point of damage and healing, which ability landed each kill, souls, health, positions and FPS. It runs entirely on Cloudflare\'s free plan: no card, no server to babysit.' },

      { type: 'h', text: 'The architecture: four parts, one job each' },
      { type: 'table', headers: ['Part', 'Where it runs', 'What it does'], rows: [
        ['UZL_TelemetrySubsystem', 'Unreal, every machine', 'Collects events, sums frequent ones, writes a local .jsonl, POSTs a batch every 10 s'],
        ['The API', 'Cloudflare Worker (JavaScript)', 'Checks the key, cleans each event, inserts the batch, answers stats queries'],
        ['The database', 'Cloudflare D1 (SQLite)', 'One table, one row per event'],
        ['The dashboard', 'Same Worker, static HTML + Chart.js', 'Calls /v1/stats/… and draws charts'],
      ]},
      { type: 'p', text: 'Only the first part lives in the game. The other three stay up whether my PC is on or not, and the dashboard and the API share one URL: `/v1/*` runs Worker code, everything else is served from the dashboard folder.' },
      { type: 'p', text: 'On the Unreal side it\'s a `UGameInstanceSubsystem`, so the engine creates one per game instance automatically and it survives map changes. Everything tunable is a `Config` property, so playtest builds can change sample rates without a recompile:' },
      { type: 'code', language: 'cpp', caption: 'Public/Telemetry/ZL_TelemetrySubsystem.h', code:
`UCLASS(Config=Game)
class ZEROLOCK_API UZL_TelemetrySubsystem : public UGameInstanceSubsystem
{
    GENERATED_BODY()

public:
    static UZL_TelemetrySubsystem* Get(const UObject* WorldContextObject);

    // --- Match (server) ---
    FString BeginMatch(UWorld* World, const FString& ModeName);
    void EndMatch(int32 RedScore, int32 BlueScore);

    // --- Gameplay (server) ---
    void RecordHeroPick(APlayerState* PS, UClass* HeroClass, bool bInitialPick);
    void RecordDamage(AZeroLockCharacter* Source, AZeroLockCharacter* Target,
                      const FString& SourceName, const FString& DamageType,
                      float Amount, bool bKillingBlow);
    void RecordHeal(AZeroLockCharacter* Source, AZeroLockCharacter* Target, float Amount);
    void RecordAbilityUse(AZeroLockCharacter* Hero, const UGameplayAbility* Ability);
    void RecordDeath(AZeroLockCharacter* Victim, AZeroLockCharacter* Killer, int32 NumAssists);

    /** Any other event (from BP too). Attributes go into the event's "extra" object. */
    UFUNCTION(BlueprintCallable, Category="Telemetry")
    void RecordCustomEvent(const FString& EventType, const TMap<FString, FString>& Attributes);

    UPROPERTY(Config) float FlushInterval = 10.f;
    UPROPERTY(Config) float PerfSampleInterval = 10.f;
    UPROPERTY(Config) float PositionSampleInterval = 5.f;   // heatmaps, 0 = off
    UPROPERTY(Config) int32 MaxEventsPerRequest = 500;
    UPROPERTY(Config) int32 MaxBufferedEvents = 20000;      // oldest dropped past this
};` },

      { type: 'h', text: 'One ticker drives everything' },
      { type: 'p', text: 'Instead of a world timer, the subsystem registers an `FTSTicker` on startup. It runs every frame even without a world (main menu, map travel), accumulates frame times for the perf sample, and drives three independent timers: perf every 10 s, hero positions every 5 s, and the network flush every 10 s.' },
      { type: 'code', language: 'cpp', caption: 'Private/Telemetry/ZL_TelemetrySubsystem.cpp', code:
`void UZL_TelemetrySubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
    Super::Initialize(Collection);
    LoadLocalOverrides();

    SessionId = FGuid::NewGuid().ToString(EGuidFormats::Digits).Left(12).ToLower();
    LocalFilePath = FPaths::ProjectSavedDir() / TEXT("Telemetry") /
        FString::Printf(TEXT("%s_%s.jsonl"), *FDateTime::Now().ToString(TEXT("%Y%m%d_%H%M%S")), *SessionId);

    if (!bEnabled) return;
    TickerHandle = FTSTicker::GetCoreTicker().AddTicker(
        FTickerDelegate::CreateUObject(this, &UZL_TelemetrySubsystem::Tick));
}

bool UZL_TelemetrySubsystem::Tick(float DeltaTime)
{
    PerfFrames++;
    PerfFrameTimeSum += DeltaTime;
    PerfFrameTimeMax = FMath::Max(PerfFrameTimeMax, static_cast<double>(DeltaTime));
    if (DeltaTime > HitchSeconds) PerfHitches++;

    PerfTimer += DeltaTime;
    if (PerfTimer >= PerfSampleInterval) { SamplePerf(); PerfTimer = 0.f; }

    if (PositionSampleInterval > 0.f)
    {
        PositionTimer += DeltaTime;
        if (PositionTimer >= PositionSampleInterval) { SamplePositions(); PositionTimer = 0.f; }
    }

    FlushTimer += DeltaTime;
    if (FlushTimer >= FlushInterval) { Flush(); FlushTimer = 0.f; }
    return true;   // keep ticking
}` },

      { type: 'h', text: 'Life of a single hit' },
      { type: 'p', text: 'The easiest way to explain the system is to follow one event. Pocket\'s Barrage hits Lash for 120 spirit damage:' },
      { type: 'steps', items: [
        { title: 'The ability applies damage and names itself', text: 'The projectile calls `ApplySpiritDamage(TargetASC, Damage, this)`. The third argument is new: the helper turns `this` into a readable name and parks it on the ASC while the effect applies.' },
        { title: 'The attribute set reports it', text: '`PostGameplayEffectExecute` reads the parked name, works out the damage type from the `Damage.Tag.Spirit` tag, and passes the health actually lost (no overkill) to the subsystem.' },
        { title: 'The subsystem adds it to a running total', text: 'Not a row per hit: 120 is added to the Pocket → Lash total for that ability, and it remembers this was the last thing that hurt Lash, in case Lash dies.' },
        { title: 'Every 10 seconds, totals become events', text: 'The total becomes one `damage` event (value = summed damage, count = hits) and is appended to a local .jsonl file.' },
        { title: 'The batch goes over HTTPS', text: '`POST /v1/events` with a bearer key. The game never waits; a callback handles the answer.' },
        { title: 'The Worker validates and stores it', text: 'Wrong key → 401, too big → 413, not JSON → 400. Otherwise the whole batch goes in with one SQL statement.' },
        { title: 'The dashboard asks and draws', text: '`GET /v1/stats/abilities` runs a `GROUP BY` and Chart.js turns it into the "Damage by ability" bar.' },
      ]},

      { type: 'h', text: 'Why a match is thousands of rows, not millions' },
      { type: 'p', text: 'Weapons fire many times a second. Instead of one row per bullet, damage, healing and ability uses are summed in memory per combination and sent once per flush. The trick is the bucket key: the event\'s identifying fields serialised to JSON, so two hits with the same attacker, victim, source and type land in the same bucket.' },
      { type: 'code', language: 'cpp', caption: 'ZL_TelemetrySubsystem.cpp · RecordDamage', code:
`const TSharedRef<FJsonObject> Probe = MakeShared<FJsonObject>();
AddHero(Probe, Source, TEXT(""));           // player, hero, team
AddHero(Probe, Target, TEXT("target_"));    // target, target_hero, target_team
Probe->SetStringField(TEXT("ability"), SourceName);
Probe->SetStringField(TEXT("damage_type"), DamageType);

// One total per attacker, victim and source.
const FString Key = ToJsonLine(Probe);
FDamageTotal& Total = DamageTotals.FindOrAdd(Key);
if (!Total.Base) Total.Base = Probe;
Total.Amount += Amount;
Total.Hits++;
if (bKillingBlow) Total.Kills++;

LastDamageSource.Add(Target, TPair<FString, FString>(SourceName, DamageType));` },
      { type: 'p', text: '`LastDamageSource` is how kills know their ability: when the victim dies, `RecordDeath` looks up the last thing that hit them, which is the killing blow. It also stores where both players were, so the dashboard can show average kill distance per ability:' },
      { type: 'code', language: 'cpp', caption: 'ZL_TelemetrySubsystem.cpp · RecordDeath', code:
`void UZL_TelemetrySubsystem::RecordDeath(AZeroLockCharacter* Victim, AZeroLockCharacter* Killer, int32 NumAssists)
{
    if (!IsInMatch() || !Victim) return;

    // "player" is the killer, "target" the victim, like damage rows.
    const TSharedRef<FJsonObject> Event = MakeEvent(TEXT("death"));
    AddHero(Event, Killer, TEXT(""));
    AddHero(Event, Victim, TEXT("target_"));
    if (const TPair<FString, FString>* KillingBlow = LastDamageSource.Find(Victim))
    {
        Event->SetStringField(TEXT("ability"), KillingBlow->Key);
        Event->SetStringField(TEXT("damage_type"), KillingBlow->Value);
    }
    Event->SetNumberField(TEXT("count"), NumAssists);
    AddLocation(Event, Victim->GetActorLocation(), TEXT(""));
    if (Killer)
    {
        const TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
        AddLocation(Extra, Killer->GetActorLocation(), TEXT("killer_"));
        Extra->SetNumberField(TEXT("distance"),
            FMath::RoundToInt(FVector::Dist(Killer->GetActorLocation(), Victim->GetActorLocation())));
        Event->SetObjectField(TEXT("extra"), Extra);
    }
    AddEvent(Event);
    LastDamageSource.Remove(Victim);
}` },
      { type: 'p', text: 'Every 10 seconds the buckets are turned into real events. Each bucket already holds its identifying fields, so emitting is just copying them and adding the totals:' },
      { type: 'code', language: 'cpp', caption: 'ZL_TelemetrySubsystem.cpp · FlushTotals', code:
`void UZL_TelemetrySubsystem::FlushTotals()
{
    auto Emit = [this](const FString& Type, const TSharedPtr<FJsonObject>& Base,
                       double Amount, int32 Count) -> TSharedRef<FJsonObject>
    {
        const TSharedRef<FJsonObject> Event = MakeEvent(Type);
        for (const TPair<FString, TSharedPtr<FJsonValue>>& Field : Base->Values)
        {
            Event->SetField(Field.Key, Field.Value);
        }
        Event->SetNumberField(TEXT("value"), Round1(Amount));
        Event->SetNumberField(TEXT("count"), Count);
        AddEvent(Event);
        return Event;
    };

    for (const TPair<FString, FDamageTotal>& Pair : DamageTotals)
    {
        const TSharedRef<FJsonObject> Event = Emit(TEXT("damage"), Pair.Value.Base, Pair.Value.Amount, Pair.Value.Hits);
        if (Pair.Value.Kills > 0)
        {
            const TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
            Extra->SetNumberField(TEXT("kills"), Pair.Value.Kills);
            Event->SetObjectField(TEXT("extra"), Extra);
        }
    }
    for (const TPair<FString, FCountTotal>& Pair : HealTotals)
        Emit(TEXT("heal"), Pair.Value.Base, Pair.Value.Amount, Pair.Value.Count);
    for (const TPair<FString, FCountTotal>& Pair : AbilityTotals)
        Emit(TEXT("ability_use"), Pair.Value.Base, Pair.Value.Count, Pair.Value.Count);

    DamageTotals.Reset();
    HealTotals.Reset();
    AbilityTotals.Reset();
}` },

      { type: 'h', text: 'Naming damage inside GAS with TGuardValue' },
      { type: 'p', text: 'GAS damage flows through gameplay effects, and by the time the attribute set sees it, the "who did this" is mostly gone. I added an optional `DamageSource` argument to the three damage helpers on the ASC. The helper stores a cleaned class name for exactly the duration of the apply using `TGuardValue`, which restores the old value when it goes out of scope:' },
      { type: 'code', language: 'cpp', caption: 'BaseCharAbilitySystemComponent.cpp · ApplySpiritDamage', code:
`// Telemetry reads this in PostGameplayEffectExecute, which runs inside the apply.
TGuardValue<FString> TelemetrySourceGuard(TelemetryDamageSource,
    DamageSource ? UZL_TelemetrySubsystem::CleanClassName(DamageSource->GetClass())
                 : TelemetryDamageSource);

ApplyGameplayEffectSpecToTarget(*SpecHandle.Data.Get(), TargetASC);` },
      { type: 'p', text: '`CleanClassName` strips `_C`, `BP_`, `GA_` and project prefixes, so a C++ class and its Blueprint child report the same name. Melee has no ability object, so it labels itself `LightMelee` / `HeavyMelee`. If nothing named the damage, it falls back to the effect\'s ability, then to the damage type.' },
      { type: 'code', language: 'cpp', caption: 'ZL_TelemetrySubsystem.cpp · names and player ids', code:
`FString UZL_TelemetrySubsystem::CleanClassName(const UClass* Class)
{
    if (!Class) return FString();
    FString Name = Class->GetName();
    Name.RemoveFromEnd(TEXT("_C"));
    // C++ classes and their BPs should read the same: ZL_Pocket_X and BP_Pocket_X are both Pocket_X.
    const TCHAR* Prefixes[] = { TEXT("BP_"), TEXT("ZL_"), TEXT("GA_"), TEXT("_") };
    for (bool bStripped = true; bStripped;)
    {
        bStripped = false;
        for (const TCHAR* Prefix : Prefixes)
            bStripped |= Name.RemoveFromStart(Prefix);
    }
    return Name.IsEmpty() ? Class->GetName() : Name;
}

FString UZL_TelemetrySubsystem::PlayerKey(const APlayerState* PS)
{
    if (!PS) return FString();
    // Hash of the online id: stable across matches for the same account,
    // without sending the account id itself.
    const FString NetId = PS->GetUniqueId().IsValid() ? PS->GetUniqueId().ToString() : FString();
    if (NetId.IsEmpty()) return FString::Printf(TEXT("p%d"), PS->GetPlayerId());
    return FMD5::HashAnsiString(*NetId).Left(12);
}` },

      { type: 'h', text: 'Non-blocking HTTP from Unreal' },
      { type: 'p', text: 'A flush writes only new events to disk, merges them with anything waiting for a retry, and splits the result into requests of at most 500 events:' },
      { type: 'code', language: 'cpp', caption: 'ZL_TelemetrySubsystem.cpp · Flush', code:
`void UZL_TelemetrySubsystem::Flush()
{
    if (!bEnabled) return;
    FlushTotals();

    // Only new events go to the local file; failed sends wait in RetryEvents, which is already on disk.
    TArray<TSharedPtr<FJsonObject>> New = MoveTemp(Events);
    Events.Reset();
    if (bWriteLocalFile && !New.IsEmpty()) WriteLocal(New);
    if (IngestUrl.IsEmpty()) return;

    TArray<TSharedPtr<FJsonObject>> All = MoveTemp(RetryEvents);
    RetryEvents.Reset();
    All.Append(MoveTemp(New));

    for (int32 Start = 0; Start < All.Num(); Start += MaxEventsPerRequest)
    {
        const int32 Num = FMath::Min(MaxEventsPerRequest, All.Num() - Start);
        SendBatch(TArray<TSharedPtr<FJsonObject>>(All.GetData() + Start, Num));
    }
}` },
      { type: 'p', text: 'What goes over the wire is a flat JSON object per event. The same fields are reused across event types, and anything type-specific lives in `extra`:' },
      { type: 'code', language: 'json', caption: 'POST /v1/events · request body', code:
`{
  "session": "9643a8614080",
  "build":   "0.1",
  "role":    "host",
  "events": [
    {
      "match_id": "56b1f294…", "t": 12.8, "type": "death",
      "player": "c0c7e566c2a1", "hero": "Pocket", "team": "red",
      "target": "f755234f5b71", "target_hero": "Apollo", "target_team": "blue",
      "ability": "Pocket_BarrageProjectile", "damage_type": "spirit", "count": 0,
      "x": -2242, "y": 3150, "z": 115,
      "extra": { "killer_x": -1712, "killer_y": 2675, "killer_z": 191, "distance": 716 }
    }
  ]
}` },
      { type: 'p', text: 'Unreal\'s HTTP module is asynchronous: `ProcessRequest()` returns immediately and a callback fires on the game thread when the server answers. The interesting part is deciding what to do on failure.' },
      { type: 'code', language: 'cpp', caption: 'ZL_TelemetrySubsystem.cpp · SendBatch', code:
`Request->OnProcessRequestComplete().BindWeakLambda(this,
    [this, Batch = MoveTemp(Batch)](FHttpRequestPtr, FHttpResponsePtr Response, bool bConnected)
{
    const int32 Code = Response ? Response->GetResponseCode() : 0;
    if (bConnected && EHttpResponseCodes::IsOk(Code)) return;   // stored

    // No connection, server error or rate limit: try again next flush.
    // Anything else (bad key, rejected data) would fail again, so drop it.
    const bool bRetry = !bConnected || Code >= 500 || Code == 429;
    if (bRetry && RetryEvents.Num() + Batch.Num() <= MaxBufferedEvents)
        RetryEvents.Append(Batch);
});
Request->ProcessRequest();  // does not block` },
      { type: 'list', items: [
        '**BindWeakLambda**: if the game instance shuts down mid-request, the callback is skipped instead of crashing on a dead subsystem.',
        '**Separate retry queue**: failed batches are re-sent next flush but not written to the local file twice (an early version did, and duplicated events).',
        '**Local .jsonl safety net**: every event hits disk before it is sent, so an offline playtest can be uploaded later with a small Node script.',
      ]},

      { type: 'h', text: 'The API: one SQL statement per batch' },
      { type: 'p', text: 'The Worker is one exported `fetch(request, env)` function. Cloudflare calls it for every request; `env` holds the database, the dashboard files and the secrets. Routing is three `if`s:' },
      { type: 'code', language: 'javascript', caption: 'Tools/Telemetry/worker/src/index.js · routing', code:
`export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/v1/events') {
        if (request.method !== 'POST') return json({ error: 'use POST' }, 405);
        return await handleIngest(request, env);
      }
      if (url.pathname.startsWith('/v1/stats/')) {
        if (request.method !== 'GET') return json({ error: 'use GET' }, 405);
        if (env.READ_KEY && bearer(request) !== env.READ_KEY) return json({ error: 'bad read key' }, 401);
        return await handleStats(url.pathname.slice('/v1/stats/'.length), url.searchParams, env);
      }
      if (url.pathname.startsWith('/v1/')) return json({ error: 'not found' }, 404);

      // Not an API call: serve the dashboard files.
      return env.ASSETS.fetch(request);
    } catch (err) {
      console.error(err);   // visible in \`wrangler tail\`
      return json({ error: 'server error' }, 500);
    }
  },
};` },
      { type: 'p', text: 'The ingest key ships inside every build, so the API treats incoming data as untrusted. Each event keeps only known fields with the right types:' },
      { type: 'code', language: 'javascript', caption: 'worker/src/index.js · cleanEvent', code:
`const MAX_STRING = 64;
const MAX_EXTRA = 1024;
const STRING_FIELDS = ['match_id', 'type', 'player', 'hero', 'team', 'target', 'target_hero',
                       'target_team', 'ability', 'damage_type', 'item'];
const NUMBER_FIELDS = ['t', 'value', 'count', 'x', 'y', 'z'];

function cleanEvent(event) {
  if (!event || typeof event !== 'object') return null;
  const type = event.type;
  if (typeof type !== 'string' || !/^[a-z_]{1,32}$/.test(type)) return null;

  const row = {};
  for (const field of STRING_FIELDS) {
    const value = cleanString(event[field]);
    if (value !== null) row[field] = value;
  }
  for (const field of NUMBER_FIELDS) {
    const value = event[field];
    if (typeof value === 'number' && Number.isFinite(value)) row[field] = value;
  }
  if (event.extra && typeof event.extra === 'object') {
    const extra = JSON.stringify(event.extra);
    if (extra.length <= MAX_EXTRA) row.extra = extra;
  }
  return row;
}` },
      { type: 'p', text: 'Then the whole batch is inserted at once by passing it as a single JSON parameter and letting SQLite\'s `json_each` expand it into rows:' },
      { type: 'code', language: 'javascript', caption: 'worker/src/index.js · handleIngest', code:
`await env.DB.prepare(
  \`INSERT INTO events (session, build, role, match_id, t, type, player, hero, ...)
   SELECT ?1, ?2, ?3,
          json_extract(value, '$.match_id'), json_extract(value, '$.t'),
          json_extract(value, '$.type'), json_extract(value, '$.player'), ...
   FROM json_each(?4)\`
).bind(body.session, body.build, body.role, JSON.stringify(rows)).run();` },
      { type: 'callout', title: 'Never paste request data into SQL text', text: 'The `?1 ?2 …` placeholders are filled by `.bind()`, so the database treats them as values. String concatenation would let anyone holding the ingest key (which ships inside every build) run their own SQL.' },
      { type: 'p', text: 'The database is a single table. Columns are the event fields plus three from the batch, and two indexes cover the common filters:' },
      { type: 'code', language: 'sql', caption: 'Tools/Telemetry/worker/schema.sql', code:
`CREATE TABLE IF NOT EXISTS events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  session TEXT, build TEXT, role TEXT,
  match_id TEXT, t REAL, type TEXT NOT NULL,
  player TEXT, hero TEXT, team TEXT,
  target TEXT, target_hero TEXT, target_team TEXT,
  ability TEXT, damage_type TEXT, item TEXT,
  value REAL, count INTEGER,
  x REAL, y REAL, z REAL,
  extra TEXT              -- JSON; read with json_extract(extra, '$.souls')
);

CREATE INDEX idx_events_type_match ON events(type, match_id);
CREATE INDEX idx_events_match      ON events(match_id);` },
      { type: 'p', text: 'Stats endpoints (`overview`, `heroes`, `abilities`, `kills`, `timeline`, `perf`, `map`…) are each a few `SELECT … GROUP BY` queries, sent in one round trip with `env.DB.batch()` and merged in JavaScript. A shared `inMatch` clause lets every endpoint take `?match=<id>` to zoom into one match. Here\'s the Heroes tab, which joins hero picks with match results to get win rate:' },
      { type: 'code', language: 'javascript', caption: 'worker/src/index.js · handleStats("heroes")', code:
`// "AND (?1 IS NULL OR match_id = ?1)": with no ?match= every match counts.
const inMatch = 'AND (?1 IS NULL OR match_id = ?1)';
const all = (sql) => env.DB.prepare(sql).bind(match);

case 'heroes': {
  const [picks, kills, deaths, damage] = await env.DB.batch([
    all(\`WITH p AS (SELECT DISTINCT match_id, player, hero, team FROM events
                    WHERE type = 'hero_pick' \${inMatch}),
              e AS (SELECT match_id, json_extract(extra, '$.winner') AS winner FROM events
                    WHERE type = 'match_end')
         SELECT p.hero, COUNT(*) AS picks,
                SUM(CASE WHEN e.winner = p.team THEN 1 ELSE 0 END) AS wins,
                COUNT(e.match_id) AS finished
         FROM p LEFT JOIN e ON e.match_id = p.match_id GROUP BY p.hero\`),
    all(\`SELECT hero, COUNT(*) AS n FROM events WHERE type = 'death' AND hero IS NOT NULL \${inMatch} GROUP BY hero\`),
    all(\`SELECT target_hero AS hero, COUNT(*) AS n FROM events WHERE type = 'death' \${inMatch} GROUP BY target_hero\`),
    all(\`SELECT hero, ROUND(SUM(value)) AS n FROM events WHERE type = 'damage' \${inMatch} GROUP BY hero\`),
  ]);

  const heroes = {};
  const get = (hero) => (heroes[hero] ??= { hero, picks: 0, wins: 0, finished: 0, kills: 0, deaths: 0, damage: 0 });
  for (const r of picks.results)  Object.assign(get(r.hero), { picks: r.picks, wins: r.wins, finished: r.finished });
  for (const r of kills.results)  get(r.hero).kills = r.n;
  for (const r of deaths.results) get(r.hero).deaths = r.n;
  for (const r of damage.results) get(r.hero).damage = r.n;
  return json(Object.values(heroes).filter((h) => h.hero));
}` },

      { type: 'h', text: 'The dashboard' },
      { type: 'p', text: 'A single HTML file with Chart.js and eight tabs: Matches, Match timeline (running kills per team, kill feed, damage per 10 s), Heroes (pick and win rate), Damage types, Kills (killer × victim grid), Items, Performance (FPS per machine over a match) and a top-down Map of deaths and positions.' },
      { type: 'p', text: 'Each tab just lists the endpoints it needs and a render function. Switching tabs fetches them and redraws, and the read key is asked for once and kept in local storage:' },
      { type: 'code', language: 'javascript', caption: 'Tools/Telemetry/dashboard/index.html', code:
`const TABS = {
  matches: { stats: ['overview', 'matches', 'players'], render: renderMatches },
  match:   { stats: ['timeline'],                       render: renderTimeline },
  heroes:  { stats: ['heroes', 'damage_types'],         render: renderHeroes },
  damage:  { stats: ['damage_types', 'abilities'],      render: renderDamage },
  kills:   { stats: ['kills'],                          render: renderKills },
  items:   { stats: ['items', 'abilities'],             render: renderItems },
  perf:    { stats: ['perf'],                           render: renderPerf },
  map:     { stats: ['map'],                            render: renderMap },
};

async function api(name) {
  const match = document.getElementById('match').value;
  const res = await fetch(\`/v1/stats/\${name}\` + (match ? \`?match=\${encodeURIComponent(match)}\` : ''),
    { headers: readKey ? { Authorization: \`Bearer \${readKey}\` } : {} });
  if (res.status === 401) {
    readKey = prompt('Dashboard read key (READ_KEY):') || '';
    localStorage.setItem('zl-read-key', readKey);
    if (readKey) return api(name);
  }
  if (!res.ok) throw new Error(\`\${name}: HTTP \${res.status}\`);
  return res.json();
}

function draw(id, config) {
  charts[id]?.destroy();
  charts[id] = new Chart(document.getElementById(id),
    { ...config, options: { responsive: true, maintainAspectRatio: false, ...config.options } });
}` },

      { type: 'h', text: 'Adding a new stat' },
      { type: 'p', text: 'The API stores any event with a valid type, so recording something new is one line in the game, from C++ or Blueprint. For example, jump pad usage:' },
      { type: 'code', language: 'cpp', caption: 'Anywhere on the server', code:
`if (UZL_TelemetrySubsystem* Telemetry = UZL_TelemetrySubsystem::Get(this))
{
    Telemetry->RecordCustomEvent(TEXT("jump_pad"), {{ TEXT("pad"), PadName }});
}` },
      { type: 'p', text: 'Then a `SELECT … GROUP BY` case in the Worker and a `<canvas>` in the dashboard. Sample rates and endpoints live in config, with the keys in a gitignored file:' },
      { type: 'code', language: 'ini', caption: 'Config/DefaultGame.ini', code:
`[/Script/ZeroLock.ZL_TelemetrySubsystem]
bEnabled=True
bWriteLocalFile=True
FlushInterval=10.0
PerfSampleInterval=10.0
PositionSampleInterval=5.0

; Command line overrides: -TelemetryUrl=…  -TelemetryKey=…  -NoTelemetry` },

      { type: 'h', text: 'Staying on the free plan' },
      { type: 'table', headers: ['Limit', 'Size', 'What it means here'], rows: [
        ['Worker requests', '100,000 / day', 'One request per machine per 10 s ≈ 8,600 per machine per playing day'],
        ['Rows written', '100,000 / day', '12 players × 30 min ≈ 15–25k rows thanks to aggregation'],
        ['Storage', '5 GB', 'Tens of millions of rows, years of playtests'],
      ]},

      { type: 'h', text: 'What I took away' },
      { type: 'list', items: [
        '**Aggregate at the source.** Summing per attacker/victim/ability before sending cut row counts by orders of magnitude without losing anything I actually chart.',
        '**Attribution is the hard part.** Getting "which ability killed whom" out of GAS needed a small, scoped hook (`TGuardValue`) rather than a rewrite.',
        '**Plan for failure explicitly.** Retry what might succeed, drop what never will, and keep a local copy of everything.',
        '**Adding a stat is cheap.** Any event with a valid type is stored; new details go in `extra`, so a new metric is one `RecordCustomEvent` call, one SQL query and one chart.',
      ]},
      { type: 'p', text: 'Next up: a real match end condition, and using the per-ability damage data to drive the first proper balance pass.' },
    ],
  }
