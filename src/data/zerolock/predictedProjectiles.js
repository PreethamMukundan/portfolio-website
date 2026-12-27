// ZeroLock mechanic post. Block types: see src/components/ArticleBlocks.jsx

export default {
  id: 'predicted-projectiles',
  title: 'Predicted Projectiles: Instant Shots on Any Ping',
  subtitle: 'Weapons with no hitscan: a fake bullet on the shooter\'s screen, a server bullet fast-forwarded by ping, and a clean hand-off between them.',
  description: 'How ZeroLock\'s weapons fire real projectiles that feel instant online: GAS fires a client-side fake, sends spawn data as target data, and the server spawns a fast-forwarded authoritative bullet that takes over.',
  featured: false,
  readTime: '10 min read',
  tags: ['Unreal Engine 5', 'C++', 'GAS', 'Networking', 'Client Prediction', 'Weapons'],
  media: ['/assets/videos/ZeroLock/PredictedProjectiles.mp4'],
  blocks: [
    { type: 'p', text: 'Every weapon in **ZeroLock** fires real projectiles with travel time, not hitscan traces. That\'s great for gameplay (leading targets, dodging) and terrible for networking: if the shooter waits for the server to spawn the bullet, every shot is delayed by their ping.' },
    { type: 'p', text: 'The solution is **projectile prediction**. The shooter sees a fake bullet the instant they click. The server spawns the real one where the client said, then fast-forwards it to make up for latency. The two are linked, and the real one takes over if they disagree. The approach builds on the predicted-projectile technique shared by the Unreal community (sreitich\'s write-up in particular), adapted to ZeroLock\'s GAS and weapon setup.' },

    { type: 'h', text: 'There is no weapon actor' },
    { type: 'p', text: 'Primary fire is a **GAS ability**, `UZL_GA_WeaponFire`, LocalPredicted and instanced per execution. Holding the trigger runs a local timer at the hero\'s `FireRate` attribute, which activates the ability each tick while there\'s ammo. Ammo is the ability\'s **cost**, a SetByCaller gameplay effect applied inside the prediction window, so the client\'s ammo count drops instantly and rolls back if the server refuses.' },
    { type: 'table', headers: ['Fire mode', 'Behaviour'], rows: [
      ['Single', 'One projectile per activation'],
      ['Burst', '`BurstCount` shots chained with short delays; costs one ammo per shot'],
      ['Shotgun', '`PelletCount` projectiles in a `SpreadAngle` cone; costs one ammo per trigger pull'],
    ]},
    { type: 'p', text: 'Each hero has a weapon profile (fire mode, pellets, burst, falloff ranges, muzzle socket) that overrides the ability\'s defaults, so one fire ability serves every hero.' },

    { type: 'h', text: 'The life of one shot' },
    { type: 'steps', items: [
      { title: 'Client fires a fake', text: 'The spawn task creates a **fake projectile** with a unique id and keeps it in the player controller\'s list of fakes.' },
      { title: 'Client sends spawn data', text: 'Location, rotation and id go to the server as **GAS target data**, inside a scoped prediction window.' },
      { title: 'Server spawns the real bullet', text: 'At the client\'s transform, then ticks it forward by part of the shooter\'s ping so it catches up to where the fake is.' },
      { title: 'Owner links the two', text: 'When the real bullet replicates back, it finds its fake by id, stays hidden, and lets the fake keep flying.' },
      { title: 'Server decides hits', text: 'Only the server bullet applies damage; detonation info replicates so other clients play the impact.' },
    ]},

    { type: 'h', text: 'Client: tell the server, spawn the fake' },
    { type: 'code', language: 'cpp', caption: 'Weapon/ZL_Task_SpawnPredictedProjectile.cpp', code:
`void UZL_Task_SpawnPredictedProjectile::SpawnDelayedFakeProjectile()
{
    AZero_BasePlayerController* ZeroPc = DelayedProjectileInfo.ZeroPC.Get();
    FTransform SpawnTransform(DelayedProjectileInfo.SpawnRotation, DelayedProjectileInfo.SpawnLocation);

    AProjectile* NewProjectile = GetWorld()->SpawnActorDeferred<AProjectile>(
        DelayedProjectileInfo.ProjectileClass, SpawnTransform,
        AbilitySystemComponent->GetOwnerActor(),
        Cast<APawn>(Ability->GetCurrentActorInfo()->AvatarActor.Get()),
        ESpawnActorCollisionHandlingMethod::AlwaysSpawn);

    if (NewProjectile)
    {
        // Initialize state BEFORE BeginPlay runs.
        NewProjectile->InitProjectileId(DelayedProjectileInfo.ProjectileId);
        NewProjectile->InitFakeProjectile(ZeroPc, DelayedProjectileInfo.ProjectileId);
        NewProjectile->bIsFakeProjectile = true;
        NewProjectile->FinishSpawning(SpawnTransform);

        SpawnedFakeProj = NewProjectile;
        return;
    }

    // The server already has the spawn data, so its bullet still shows without a fake.
    EndTask();
}

void UZL_Task_SpawnPredictedProjectile::SendSpawnDataToServer(const FVector& InLocation, const FRotator& InRotation,
                                                             uint32 InProjectileId)
{
    const bool bGenerateNewKey = !AbilitySystemComponent->ScopedPredictionKey.IsValidForMorePrediction();
    FScopedPredictionWindow ScopedPrediction(AbilitySystemComponent.Get(), bGenerateNewKey);

    FGameplayAbilityTargetDataHandle Handle =
        FGameplayAbilityTargetData_ProjectileSpawnInfo::MakeProjectileSpawnInfoTargetData(InLocation, InRotation, InProjectileId);
    AbilitySystemComponent->CallServerSetReplicatedTargetData(GetAbilitySpecHandle(), GetActivationPredictionKey(),
                                                              Handle, FGameplayTag(), AbilitySystemComponent->ScopedPredictionKey);
}` },
    { type: 'p', text: 'Using GAS target data instead of a custom RPC means the spawn rides on the ability\'s own prediction key, so it\'s ordered with the activation and cleaned up with it.' },

    { type: 'h', text: 'Server: spawn and fast-forward' },
    { type: 'p', text: 'A burst or shotgun starts several spawn tasks on the server at once, all listening to the same ability. A small ASC helper, `TryConsumeClientReplicatedTargetData`, lets each task consume exactly **one** client packet, so N pellets become N server bullets, never N² or one:' },
    { type: 'code', language: 'cpp', caption: 'ZL_Task_SpawnPredictedProjectile.cpp · OnSpawnDataReplicated (simplified)', code:
`void UZL_Task_SpawnPredictedProjectile::OnSpawnDataReplicated(const FGameplayAbilityTargetDataHandle& Data, FGameplayTag)
{
    const FGameplayAbilityTargetData* TargetData = Data.Get(0);

    // One packet per task: each server task spawns exactly one projectile for one client task.
    if (!Cast<UBaseCharAbilitySystemComponent>(AbilitySystemComponent)
            ->TryConsumeClientReplicatedTargetData(GetAbilitySpecHandle(), GetActivationPredictionKey()))
    {
        return;
    }

    const auto* SpawnInfo = static_cast<const FGameplayAbilityTargetData_ProjectileSpawnInfo*>(TargetData);
    AZero_BasePlayerController* ZeroPc = Cast<AZero_BasePlayerController>(Ability->GetCurrentActorInfo()->PlayerController.Get());
    const float ForwardPredictionTime = ZeroPc ? ZeroPc->GetForwardPredictionTime() : 0.f;
    const FTransform SpawnTransform(SpawnInfo->SpawnRotation, SpawnInfo->SpawnLocation);

    AProjectile* NewProjectile = GetWorld()->SpawnActorDeferred<AProjectile>(ServerProjectileClass, SpawnTransform,
        AbilitySystemComponent->GetOwnerActor(), Cast<APawn>(Ability->GetCurrentActorInfo()->AvatarActor.Get()),
        ESpawnActorCollisionHandlingMethod::AlwaysSpawn);

    NewProjectile->InitProjectileId(SpawnInfo->ProjectileId);
    NewProjectile->FinishSpawning(SpawnTransform);

    // Fast-forward to where the shooter's fake bullet already is.
    NewProjectile->TickActor(ForwardPredictionTime * NewProjectile->CustomTimeDilation, LEVELTICK_All, NewProjectile->PrimaryActorTick);
    NewProjectile->ProjectileMovement->TickComponent(ForwardPredictionTime * NewProjectile->CustomTimeDilation, LEVELTICK_All, nullptr);

    // It skipped ahead, so it lives that much less (at least 0.2 s, enough to replicate).
    NewProjectile->SetLifeSpan(FMath::Max(0.2f, NewProjectile->GetLifeSpan() - ForwardPredictionTime));
    EndTask();
}` },

    { type: 'h', text: 'How far to fast-forward' },
    { type: 'p', text: 'Fast-forwarding by the full ping would be perfectly fair to the shooter and unfair to the target, who would get hit by a bullet that appeared half a ping down its path. So the server moves the bullet **part of the way**, and caps how much latency it will compensate. At very high ping, the client tells the server right away but delays its own fake slightly, instead of letting the gap grow:' },
    { type: 'code', language: 'cpp', caption: 'Zero_BasePlayerController.cpp', code:
`float AZero_BasePlayerController::GetForwardPredictionTime() const
{
    /* Divide by 1000 to convert ping from ms to s, and by ClientBiasPct to put the projectile somewhere between
     * where the client wants it and where the server wants it, for fairness. */
    return (PlayerState && GetNetMode() != NM_Standalone)
        ? 0.001f * ClientBiasPct * FMath::Clamp(PlayerState->ExactPing - (IsLocalController() ? 0.f : PredictionLatencyReduction),
                                                0.f, MaxPredictionPing)
        : 0.f;
}

float AZero_BasePlayerController::GetProjectileSleepTime() const
{
    // At high latencies, fakes wait until they can be forward-predicted at the maximum prediction ping.
    return 0.001f * FMath::Max(0.f, PlayerState->ExactPing - PredictionLatencyReduction - MaxPredictionPing);
}` },
    { type: 'table', headers: ['Setting', 'Value', 'Meaning'], rows: [
      ['ClientBiasPct', '0.5', 'Meet halfway between shooter and server'],
      ['PredictionLatencyReduction', '20 ms', 'Shaved off remote clients\' ping'],
      ['MaxPredictionPing', '120 ms', 'Above this, the shooter\'s own fake waits instead'],
    ]},

    { type: 'h', text: 'Linking the fake and the real bullet' },
    { type: 'p', text: 'When the authoritative bullet replicates to the shooter, it finds the fake with the same id and hides itself, remembering how far apart the two were. The fake keeps flying smoothly. If the fake turns out to have missed what the server hit, the real bullet takes over after a short delay:' },
    { type: 'code', language: 'cpp', caption: 'Weapon/Projectile.cpp (simplified)', code:
`void AProjectile::LinkFakeProjectile(AProjectile* InFakeProjectile)
{
    LinkedFakeProjectile = InFakeProjectile;
    InFakeProjectile->LinkedAuthProjectile = this;

    // Signed distance between the two, used to correct the fake over time.
    InitialProjectileError = (GetActorLocation() - LinkedFakeProjectile->GetActorLocation()).Size();
    if (((GetActorLocation() - LinkedFakeProjectile->GetActorLocation()) | LinkedFakeProjectile->GetVelocity()) > 0.f)
    {
        InitialProjectileError *= -1.f;
    }

    // The shooter keeps watching their fake; the real one is invisible.
    SetActorHiddenInGame(true);
    TArray<USceneComponent*> Components;
    GetComponents<USceneComponent>(Components);
    for (USceneComponent* Component : Components) Component->SetVisibility(false);
}

void AProjectile::SwitchToRealProjectile()
{
    // The fake disagreed with the server: show the real one, drop the fake.
    SetActorHiddenInGame(false);
    TArray<USceneComponent*> Components;
    GetComponents<USceneComponent>(Components);
    for (USceneComponent* Component : Components) Component->SetVisibility(true);

    if (LinkedFakeProjectile)
    {
        LinkedFakeProjectile->Destroy();
        LinkedFakeProjectile = nullptr;
    }
}` },
    { type: 'p', text: 'One edge case took a while to find: at higher ping, a point-blank shot into a wall can detonate and destroy the fake **before** the real bullet arrives. The fake now removes itself from the controller\'s list when destroyed, and the real bullet replays the detonation on the owner if nothing linked, so the impact effect still shows.' },

    { type: 'h', text: 'Two modes for the gap' },
    { type: 'p', text: 'Because the server only makes up part of the ping, its bullet stays a little behind the fake. There are two ways to handle that, picked per projectile with `bCorrectFakeProjectilePositionOverTime`. The end of the video shows both, one above the other:' },
    { type: 'table', headers: ['Difference', 'Mode 1: keep the lead (used)', 'Mode 2: ease onto the server'], rows: [
      ['Shooter\'s bullet', 'Flies on untouched', 'Slows slightly until it lines up with the server\'s'],
      ['Server\'s copy on the shooter\'s screen', 'Drawn as it arrives', 'Moved forward by half the ping, to where it is on the server now'],
      ['Gap at 100 ms ping', 'About 65 ms, constant', 'About 20 ms, shrinking in flight'],
      ['Best for', 'Fast weapon shots', 'Slow projectiles, where a mismatch is easy to see'],
    ]},
    { type: 'p', text: 'ZeroLock\'s weapons use mode 1, so a shot always flies exactly how it left the gun. Mode 2 only changes what the shooter sees: the server still decides the hit, at the same moment.' },

    { type: 'h', text: 'Everyone else: replay, then detonate' },
    { type: 'p', text: 'Other players don\'t get a fake. Their copy of the bullet rewinds to the replicated spawn transform and replays its flight, and only detonates when the server\'s `DetonationInfo` arrives. Movement replication is off for the whole flight and only switches on at detonation, so a bullet costs almost no bandwidth until it hits something.' },

    { type: 'h', text: 'Aiming down the crosshair' },
    { type: 'p', text: 'With an over-the-shoulder camera, a bullet fired from the gun and aimed at the crosshair crosses the screen diagonally. ZeroLock spawns the real bullet **on the crosshair line**, at the gun\'s depth, and flies it along the camera direction, so shots go where you aim and piercing bullets stay on the crosshair. The visible tracer starts at the gun and blends onto the real path over about 10 m. If a wall blocks the line from the hero to that spawn point, it falls back to firing from the gun, so you can\'t shoot around corners from the camera.' },

    { type: 'h', text: 'Damage and falloff' },
    { type: 'p', text: 'Only the server bullet applies damage, through the same `ApplyWeaponDamage` helper as everything else (see Damage Calculation). Weapon bullets read the shooter\'s `BulletDamage` attribute, so item stats apply, and scale it by distance from the spawn point: full damage up to the falloff start, then linearly down to the end scale.' },

    { type: 'h', text: 'What I took away' },
    { type: 'list', items: [
      '**Predict the cosmetic, authorize the gameplay.** The fake gives instant feedback; only the server bullet deals damage.',
      '**Use GAS target data for spawn info.** It shares the ability\'s prediction key, so ordering and cancellation come for free.',
      '**Fairness is a dial.** Fast-forwarding by half the ping, capped, keeps both shooter and target honest.',
      '**Count the edge cases.** Point-blank hits, high ping and multi-pellet shots each needed explicit handling.',
    ]},
    { type: 'callout', title: 'Known limits', text: 'The server trusts the client\'s spawn transform without a distance check, spread is rolled on the client, and fire rate is a client timer. They\'re fine for playtests with friends and on the list before anything public.' },
  ],
}
