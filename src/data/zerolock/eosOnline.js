// ZeroLock mechanic post. Block types: see src/components/ArticleBlocks.jsx

export default {
  id: 'eos-online',
  title: 'Online Play With Epic Online Services for Friend Playtests',
  subtitle: 'Lyra-style sessions on CommonUser, EOS kept in a separate config, console commands for hosting and joining, and a one-click build for testers.',
  description: 'How ZeroLock gets real online matches with friends: Lyra\'s CommonUser plugin with a game subclass, EOS isolated in a custom config, a login queue, a seamless-travel fix for listen servers, and a packaged friend build.',
  featured: false,
  readTime: '8 min read',
  tags: ['Unreal Engine 5', 'C++', 'Epic Online Services', 'Online Subsystem', 'Networking', 'Playtesting'],
  media: [],
  blocks: [
    { type: 'p', text: 'Testing a multiplayer game in the editor only goes so far. Real latency, real NAT, real machines: the bugs that matter show up when friends join from their own homes. For **ZeroLock** I wanted that to take one zip file and two console commands.' },
    { type: 'p', text: 'The setup follows **Lyra**: Epic\'s `CommonUser` plugin (copied from Lyra 5.8) handles login, sessions and lobbies through the Online Subsystem, and a small game-side subclass adds ZeroLock\'s defaults, a login queue and console commands. Epic Online Services (EOS) provides accounts, lobbies and peer-to-peer connections, so no dedicated server is needed: one player hosts a listen server.' },

    { type: 'h', text: 'Keeping EOS out of everyday development' },
    { type: 'p', text: 'EOS needs client credentials, and the repo is public. So, like Lyra\'s EOS setup, everything EOS lives in a **custom config** that is gitignored and shared privately:' },
    { type: 'table', headers: ['Config', 'Used by', 'Online subsystem'], rows: [
      ['Config/DefaultEngine.ini', 'Editor, PIE, normal builds', 'Null (LAN sessions, instant login)'],
      ['Config/Custom/EOS/DefaultEngine.ini (gitignored)', 'Anything launched with `-CustomConfig=EOS`', 'EOS: accounts, lobbies, P2P net driver, voice'],
    ]},
    { type: 'p', text: 'Day-to-day work runs on the Null subsystem with no network setup at all; adding `-CustomConfig=EOS` to the command line switches the same build to real online play. The game code never checks which one is active: it asks for the default online mode and gets LAN or Online accordingly.' },
    { type: 'code', language: 'cpp', caption: 'Online/ZL_SessionSubsystem.cpp', code:
`ECommonSessionOnlineMode UZL_SessionSubsystem::GetDefaultOnlineMode() const
{
    const IOnlineSubsystem* OSS = Online::GetSubsystem(GetWorld());
    return (OSS && OSS->GetSubsystemName() != NULL_SUBSYSTEM) ? ECommonSessionOnlineMode::Online
                                                               : ECommonSessionOnlineMode::LAN;
}

UCommonSession_HostSessionRequest* UZL_SessionSubsystem::CreateOnlineHostSessionRequest()
{
    UZL_HostSessionRequest* Request = NewObject<UZL_HostSessionRequest>(this);
    Request->OnlineMode = GetDefaultOnlineMode();
    Request->bUseLobbies = bUseLobbiesDefault;              // EOS lobbies
    Request->bUseLobbiesVoiceChat = bUseLobbiesVoiceChatDefault;
    Request->bUsePresence = true;
    Request->ModeNameForAdvertisement = ModeName;            // "TDM"
    Request->MapPath = DefaultMatchMap;                      // our maps aren't primary assets, so a path instead of a MapID
    Request->MaxPlayerCount = DefaultMaxPlayers;             // 12
    return Request;
}` },

    { type: 'h', text: 'Log in first, whatever you asked for' },
    { type: 'p', text: 'Hosting, finding and joining all need a logged-in user. Rather than make every caller check, the subsystem queues the action and runs it when login finishes. A second request during an ongoing login just joins the queue:' },
    { type: 'code', language: 'cpp', caption: 'ZL_SessionSubsystem.cpp · RunAfterLogin', code:
`void UZL_SessionSubsystem::RunAfterLogin(TFunction<void()>&& Action)
{
    if (IsLoggedInOnline())
    {
        Action();
        return;
    }

    UCommonUserSubsystem* Users = GetGameInstance()->GetSubsystem<UCommonUserSubsystem>();
    ActionsAfterLogin.Add(MoveTemp(Action));

    const ECommonUserInitializationState State = Users->GetLocalPlayerInitializationState(0);
    if (ActionsAfterLogin.Num() > 1 && (State == ECommonUserInitializationState::DoingInitialLogin
                                     || State == ECommonUserInitializationState::DoingNetworkLogin))
    {
        return;   // already logging in: the action runs when it finishes
    }

    FCommonUserInitializeParams Params;
    Params.LocalPlayerIndex = 0;
    Params.RequestedPrivilege = ECommonUserPrivilege::CanPlayOnline;
    Params.OnlineContext = ECommonUserOnlineContext::Game;
    if (!Users->TryToInitializeUser(Params))
    {
        ActionsAfterLogin.Reset();
        OnLoginFinished.Broadcast(false, NSLOCTEXT("ZLSession", "LoginStartFailed", "Login could not start."));
    }
}

void UZL_SessionSubsystem::HostMatchWithMode(const FString& MapPath, int32 MaxPlayers, ECommonSessionOnlineMode Mode)
{
    UZL_HostSessionRequest* Request = CastChecked<UZL_HostSessionRequest>(CreateOnlineHostSessionRequest());
    Request->OnlineMode = Mode;
    if (!MapPath.IsEmpty()) Request->MapPath = MapPath;
    if (MaxPlayers > 0)     Request->MaxPlayerCount = MaxPlayers;

    auto DoHost = [this, Request = TStrongObjectPtr<UZL_HostSessionRequest>(Request)]()
    {
        HostSession(GetLocalPC(), Request.Get());   // create the EOS lobby, then ServerTravel(Map?listen)
    };

    if (Mode == ECommonSessionOnlineMode::Offline) DoHost();
    else                                           RunAfterLogin(MoveTemp(DoHost));
}` },
    { type: 'p', text: 'With EOS, login tries command-line credentials first (used with the EOS Dev Auth Tool to run two accounts on one PC), then a saved login, then the Epic account portal overlay.' },

    { type: 'h', text: 'The bug that made every join fail' },
    { type: 'p', text: 'The first host worked, the lobby showed up in searches, and every join failed. The client\'s reservation beacon connected fine, then its game connection got "unknown socket" on the host. The cause: CommonUser calls `ServerTravel(Map?listen)` right after creating the session, and the game mode used **seamless travel**. A seamless travel keeps the current network setup, and from a standalone world that means the listen net driver never starts. The host was advertising a lobby nobody could actually connect to:' },
    { type: 'code', language: 'cpp', caption: 'ZL_SessionSubsystem.cpp · HandleCreateSessionComplete', code:
`void UZL_SessionSubsystem::HandleCreateSessionComplete(const FOnlineResultInformation& Result)
{
    if (!Result.bWasSuccessful)
    {
        ZLSession::PrintError(FString::Printf(TEXT("Online: host failed: %s (%s)"),
                                              *Result.ErrorText.ToString(), *Result.ErrorId));
        return;
    }

    // CommonUser calls ServerTravel(Map?listen) right after this event. A seamless travel keeps the current net setup,
    // so from a standalone world it never starts listening (clients connect to nothing). Use a hard travel for that hop;
    // the new world's game mode has its own bUseSeamlessTravel again.
    UWorld* World = GetWorld();
    if (World && World->GetNetMode() == NM_Standalone)
    {
        if (AGameModeBase* GM = World->GetAuthGameMode())
        {
            GM->bUseSeamlessTravel = false;
        }
    }
}` },
    { type: 'callout', title: 'One more config line', text: 'The party reservation beacon also rejected every join until `bIsValidationStrRequired=false` was set for the beacon host, as Lyra does. Without it the host\'s beacon net driver also died, so every later join timed out, which made the first bug much harder to see.' },

    { type: 'h', text: 'Console commands instead of menus' },
    { type: 'p', text: 'There\'s no lobby UI yet, so everything online is a console command that works anywhere, PIE included. They register themselves with `FAutoConsoleCommandWithWorldAndArgs`:' },
    { type: 'table', headers: ['Command', 'Does'], rows: [
      ['ZL.Online.Login', 'Log in for online play'],
      ['ZL.Online.Host [Map|-] [MaxPlayers] [online|lan|offline]', 'Host a listen-server match; no args = the current map'],
      ['ZL.Online.QuickPlay [Map]', 'Join the first match found, else host one'],
      ['ZL.Online.Find', 'Search and print `[index] host | mode map | players | ping`'],
      ['ZL.Online.Join <Index>', 'Join a result from the last search'],
      ['ZL.Online.Leave', 'Leave the session and go back to the main menu'],
      ['ZL.Online.Status', 'Online subsystem, login state, session, net mode, map'],
    ]},
    { type: 'code', language: 'cpp', caption: 'ZL_SessionSubsystem.cpp · ZL.Online.Host', code:
`static FAutoConsoleCommandWithWorldAndArgs CmdHost(
    TEXT("ZL.Online.Host"),
    TEXT("ZL.Online.Host [MapPath|-] [MaxPlayers] [online|lan|offline]. Host a listen-server match."),
    FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
    {
        UZL_SessionSubsystem* Sessions = ZLSession::Get(World);
        if (!Sessions) return;

        FString MapPath;
        if (Args.Num() == 0)
        {
            // Host on the map we're standing in (strip the PIE prefix so the travel URL is the real package).
            MapPath = UWorld::RemovePIEPrefix(World->GetOutermost()->GetName());
        }
        else if (Args[0] != TEXT("-"))
        {
            MapPath = Args[0];
        }

        const int32 MaxPlayers = Args.Num() > 1 ? FCString::Atoi(*Args[1]) : 0;
        ECommonSessionOnlineMode Mode = Sessions->GetDefaultOnlineMode();
        if (Args.Num() > 2 && !ZLSession::ParseMode(Args[2], Mode))
        {
            ZLSession::PrintError(FString::Printf(TEXT("ZL.Online.Host: unknown mode '%s'"), *Args[2]));
            return;
        }
        Sessions->HostMatchWithMode(MapPath, MaxPlayers, Mode);
    }));` },

    { type: 'h', text: 'Joining picks your hero' },
    { type: 'p', text: 'With "pick on join" on in the game mode, a player who arrives gets **no pawn**. The camera looks out from their team\'s spawn and the hero select opens (the same screen as the Character Selector post). Clicking a hero sends a server request, the game mode spawns that hero at a team start, and the HUD rebuilds itself for the new pawn.' },

    { type: 'h', text: 'A build friends can actually run' },
    { type: 'p', text: 'After packaging, one batch script assembles the tester build: the packaged game without logs or manifests, the private EOS config, the telemetry config (so their matches show on the stats dashboard; see the Telemetry post), and a launcher that turns EOS on and logs in:' },
    { type: 'code', language: 'bash', caption: 'PlayOnline.bat (inside the friend build)', code:
`ZeroLock.exe -CustomConfig=EOS -ExecCmds="ZL.Online.Login"` },
    { type: 'steps', items: [
      { title: 'Both players', text: 'Unzip, run `PlayOnline.bat`, log in to Epic the first time.' },
      { title: 'Host', text: 'Open the console and run `ZL.Online.Host`.' },
      { title: 'Friend', text: '`ZL.Online.Find`, then `ZL.Online.Join 0`.' },
      { title: 'Play', text: 'The match records to the telemetry dashboard within about 10 seconds of closing.' },
    ]},
    { type: 'p', text: 'Until the app passes Epic\'s brand review, each tester\'s Epic account has to be added to the Developer Portal organization; that\'s the only setup on their side.' },

    { type: 'h', text: 'What I took away' },
    { type: 'list', items: [
      '**Stand on Lyra.** CommonUser already solves login, sessions, lobbies, invites and presence; the game-side code is a few hundred lines.',
      '**Keep secrets in a custom config.** The default config stays safe to publish, and one command-line switch turns online on.',
      '**Seamless travel and listen servers don\'t mix from a standalone world.** That one bug looked like a networking problem for a long time.',
      '**Make testing cheap.** A zip, a batch file and two commands is what got friends to actually play it.',
    ]},
  ],
}
