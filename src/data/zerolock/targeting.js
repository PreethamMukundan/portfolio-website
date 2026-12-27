// ZeroLock mechanic post. Block types: see src/components/ArticleBlocks.jsx

export default {
  id: 'ability-targeting',
  title: 'Reusable Ability Targeting: Surface Placement and Cone Picks in GAS',
  subtitle: 'Two base abilities and two target actors that handle aiming, previews, confirm and cancel, self-cast and server re-checks for every "pick a spot" and "pick a hero" ability.',
  description: 'A reusable targeting layer on top of GAS: a surface trace with a live green/red placement preview, a cone that picks one hero with optional self-cast, three confirm styles, free cancels, and server re-checks with slack.',
  featured: false,
  readTime: '9 min read',
  tags: ['Unreal Engine 5', 'C++', 'GAS', 'Target Actors', 'Client Prediction', 'Ability Design'],
  media: ['/assets/videos/ZeroLock/AbilityTargeting.mp4'],
  blocks: [
    { type: 'p', text: 'A lot of abilities in **ZeroLock** start the same way: "pick a spot" (place a wall, drop a puddle, summon something on the ground) or "pick a hero" (buff an ally, curse an enemy). Item actives do it too. Writing aiming, previews, confirm and cancel into each one would mean every ability feels slightly different and has its own networking bugs.' },
    { type: 'p', text: 'So targeting is its own layer: **two base abilities** and **two target actors** built on GAS\'s target-actor system. An ability picks a base, fills in a few settings, and overrides one function for what happens once the target is confirmed. Seven hero abilities and the ground and ally/enemy item actives use them.' },

    { type: 'h', text: 'What the video shows' },
    { type: 'table', headers: ['Targeting', 'In the clip', 'Built on'], rows: [
      ['Pick an enemy', 'The cone takes whoever is closest to the crosshair', 'Cone base'],
      ['Pick an ally', 'Same cone, enemies ignored. With nobody in it, the cast goes on you', 'Cone base'],
      ['Pick a spot', 'A ground marker, a free cancel, then the cast', 'Surface base'],
      ['Aim from the air', 'The landing disc follows the crosshair through the charge and the dive', 'A target actor that extends the surface trace'],
      ['Steer it', 'A bird that keeps following the crosshair after it\'s fired', 'Its own projectile, no target actor'],
      ['Aim an area', 'A circle at the crosshair while hanging in the air, left click to throw', 'Its own preview, no target actor'],
    ]},
    { type: 'p', text: 'The last two are there on purpose: not every ability needs a target picked up front, so they stay outside this layer. The rest of this page is about the part that\'s shared.' },

    { type: 'h', text: 'Why not the stock target actors?' },
    { type: 'list', items: [
      'GAS\'s trace target actors filter for characters, so they can\'t target level geometry at all. "Place this on a wall" was impossible without a custom actor.',
      'Range, surface angle and "does it fit here" rules lived in each ability, and the client\'s aim preview didn\'t always match what the server accepted.',
      'Cancelling and re-pressing behaved differently ability to ability.',
    ]},

    { type: 'h', text: 'Three confirm styles, free cancels' },
    { type: 'table', headers: ['Style', 'How it plays'], rows: [
      ['Instant', 'Uses where you\'re aiming at the moment you press. An invalid spot cancels for free'],
      ['Confirm', 'Press to aim, left click to cast. An invalid spot keeps you aiming'],
      ['Quick', 'Hold to aim, release the key to cast'],
    ]},
    { type: 'p', text: 'Pressing the ability key again while aiming, or right-clicking, **cancels for free**: the ability commits (cooldown, cost) only after the target is confirmed, so a cancelled aim costs nothing. Left mouse is both primary fire and confirm, so the weapon\'s fire timer skips its shot while a cast is waiting for confirmation.' },

    { type: 'h', text: 'Surface targeting' },
    { type: 'p', text: '`AZL_GATA_SurfaceTrace` traces from the camera against **static geometry only** (players never block the aim), clips the ray to the ability\'s range measured from the hero, and checks the surface angle:' },
    { type: 'code', language: 'cpp', caption: 'GAS/TargetActors/ZL_GATA_SurfaceTrace.cpp · IsSurfaceAllowedFor', code:
`bool AZL_GATA_SurfaceTrace::IsSurfaceAllowedFor(EZL_SurfaceTargetMode Mode, float GroundAngle, float WallTolerance,
                                                const FVector& Normal)
{
    switch (Mode)
    {
    case EZL_SurfaceTargetMode::Ground:   // within GroundAngle (45°) of straight up
        return Normal.Z >= FMath::Cos(FMath::DegreesToRadians(GroundAngle));
    case EZL_SurfaceTargetMode::Wall:     // within WallTolerance (20°) of vertical
        return FMath::Abs(Normal.Z) <= FMath::Sin(FMath::DegreesToRadians(WallTolerance));
    default:                              // Any: floors, walls, ceilings
        return true;
    }
}` },
    { type: 'p', text: 'Every aim tick it combines the generic rules with the **ability\'s own placement check**, then drives the preview and reticle from the result:' },
    { type: 'code', language: 'cpp', caption: 'ZL_GATA_SurfaceTrace.cpp · PerformTrace (excerpt)', code:
`// WorldStatic only: players and other dynamic objects never block the aim.
GetWorld()->LineTraceSingleByObjectType(HitResult, ViewStart, ViewEnd, FCollisionObjectQueryParams(ECC_WorldStatic), Params);

bLastTraceWasValid = HitResult.bBlockingHit
    && FVector::DistSquared(HeroLocation, HitResult.ImpactPoint) <= FMath::Square(MaxRange)
    && IsSurfaceAllowed(HitResult.ImpactNormal)
    && (MaxAnchorDistance <= 0.f || FVector::DistSquared(AnchorLocation, HitResult.ImpactPoint) <= FMath::Square(MaxAnchorDistance))
    && !InvalidActors.Contains(HitResult.GetActor());

// The owning ability decides where the thing actually goes and whether it fits there.
FTransform Placement(FRotationMatrix::MakeFromX(HitResult.ImpactNormal).ToQuat(), HitResult.ImpactPoint);
if (HitResult.bBlockingHit && PlacementCheck && !PlacementCheck(HitResult, Placement))
{
    bLastTraceWasValid = false;
}
// Optional: enough free space in front, flush against the surface, ground under both edges.
if (bLastTraceWasValid && !Clearance.IsClear(GetWorld(), Placement, PreviewBox, InSourceActor))
{
    bLastTraceWasValid = false;
}

// Green/red preview, only on the kind of surface this targets.
UpdatePreview(HitResult.bBlockingHit && IsSurfaceAllowed(HitResult.ImpactNormal), Placement, bLastTraceWasValid);` },

    { type: 'h', text: 'One placement function, three callers' },
    { type: 'p', text: 'The key design choice: the ability\'s `GetPlacementTransform` is the **single source of truth** for "where does it go and is it allowed". The base ability hands it to the target actor as a lambda when the actor spawns, so the live preview, the client\'s confirm and the server\'s re-check all call the same function:' },
    { type: 'code', language: 'cpp', caption: 'GAS/ZL_BaseSurfaceTargetAbility.cpp · OnTargetActorSpawned (excerpt)', code:
`void UZL_BaseSurfaceTargetAbility::OnTargetActorSpawned(AGameplayAbilityTargetActor_Trace* TargetActor)
{
    if (AZL_GATA_SurfaceTrace* SurfaceTrace = Cast<AZL_GATA_SurfaceTrace>(TargetActor))
    {
        SurfaceTrace->SurfaceMode = SurfaceMode;
        SurfaceTrace->MaxRange = MaxPlacementRange.GetValueAtLevel(GetAbilityLevel()) * GetAbilityRangeScale();
        SurfaceTrace->PreviewBox = GetPreviewBox();
        if (bShowPreview)
        {
            if (PreviewMesh)     SurfaceTrace->PreviewMesh = PreviewMesh;
            if (PreviewMaterial) SurfaceTrace->PreviewMaterial = PreviewMaterial;
            SurfaceTrace->ValidPreviewColor = ValidPreviewColor;
            SurfaceTrace->InvalidPreviewColor = InvalidPreviewColor;
        }

        // The preview asks the ability, every aim tick.
        SurfaceTrace->PlacementCheck = [WeakThis = TWeakObjectPtr<UZL_BaseSurfaceTargetAbility>(this)]
            (const FHitResult& Hit, FTransform& OutPlacement)
        {
            return WeakThis.IsValid() && WeakThis->GetPlacementTransform(Hit, OutPlacement);
        };
    }
}

// Default: on the hit point, X out of the surface. Abilities override it.
bool UZL_BaseSurfaceTargetAbility::GetPlacementTransform(const FHitResult& Hit, FTransform& OutTransform) const
{
    OutTransform = FTransform(FRotationMatrix::MakeFromX(Hit.ImpactNormal).ToQuat(), Hit.ImpactPoint);
    return true;
}` },
    { type: 'p', text: 'A summon ability, for example, overrides it to snap the summon to the floor and refuse spots where it wouldn\'t fit. The preview turns red in exactly the places the server would reject:' },
    { type: 'code', language: 'cpp', caption: 'A summon ability · GetPlacementTransform (names simplified)', code:
`bool USummonAbility::GetPlacementTransform(const FHitResult& Hit, FTransform& OutTransform) const
{
    const ASummon* Defaults = SummonClass ? SummonClass->GetDefaultObject<ASummon>() : nullptr;
    const AActor* Hero = GetAvatarActorFromActorInfo();
    if (!Defaults || !Hero)
    {
        return Super::GetPlacementTransform(Hit, OutTransform);
    }

    FVector Floor;
    const bool bValid = Defaults->FindPlacementSpot(Hero, Hit.ImpactPoint, true, Floor);
    // X = up, like the base's ground placement; Z along world X so a preview box lines up with the world axes.
    OutTransform = FTransform(FRotationMatrix::MakeFromXZ(FVector::UpVector, FVector::ForwardVector).ToQuat(), Floor);
    return bValid;
}` },

    { type: 'h', text: 'Cone targeting' },
    { type: 'p', text: '`AZL_GATA_ConeSingleTarget` finds heroes in range with a sphere overlap, keeps the ones inside the aim cone with line of sight and the right team, and picks the one **closest to the aim line**. Only the aiming player runs it; the server gets the result as target data. A ring is drawn under the current target, visible only to the player aiming.' },
    { type: 'code', language: 'cpp', caption: 'GAS/TargetActors/ZL_GATA_ConeSingleTarget.cpp · IsValidConeTarget (simplified)', code:
`// Static, so the server re-check uses exactly the same rules.
bool AZL_GATA_ConeSingleTarget::IsValidConeTarget(const AZeroLockCharacter* Hero, const AZeroLockCharacter* Target,
    const FVector& Origin, const FVector& AimDir, float Range, float HalfAngleDeg, EZL_ConeTargetTeam Team, float* OutAngleDeg)
{
    if (!Hero || !IsValid(Target) || Target == Hero || Target->bIsDead) return false;

    const bool bSameTeam = Hero->IsOnSameTeam(Target);
    if ((Team == EZL_ConeTargetTeam::Enemies && bSameTeam) || (Team == EZL_ConeTargetTeam::Allies && !bSameTeam)) return false;

    const FVector ToTarget = Target->GetActorLocation() - Origin;
    if (ToTarget.SizeSquared() > FMath::Square(Range)) return false;

    const float AngleDeg = FMath::RadiansToDegrees(FMath::Acos(
        FMath::Clamp(FVector::DotProduct(ToTarget.GetSafeNormal(), AimDir.GetSafeNormal()), -1.f, 1.f)));
    if (AngleDeg > HalfAngleDeg) return false;

    // Line of sight through static geometry.
    FCollisionQueryParams Params(SCENE_QUERY_STAT(ZL_GATA_ConeSingleTarget), false, Hero);
    Params.AddIgnoredActor(Target);
    FHitResult Blocker;
    if (Hero->GetWorld()->LineTraceSingleByObjectType(Blocker, Origin, Target->GetActorLocation(),
                                                      FCollisionObjectQueryParams(ECC_WorldStatic), Params))
    {
        return false;
    }

    if (OutAngleDeg) *OutAngleDeg = AngleDeg;
    return true;
}` },

    { type: 'h', text: 'Self-cast' },
    { type: 'p', text: 'Ally-targeted abilities can target yourself in two ways, both off by default: **double-tap** the ability key within 0.3 s, or **confirm with nobody in the cone**. Either way the target data simply names the caster, so the server sees an ordinary confirm:' },
    { type: 'code', language: 'cpp', caption: 'ZL_BaseConeTargetAbility.cpp / ZL_GATA_ConeSingleTarget.cpp', code:
`// Re-pressing the key while aiming.
void UZL_BaseConeTargetAbility::OnTargetRepressed(float TimeWaited)
{
    AZL_GATA_ConeSingleTarget* Cone = ConeActor.Get();
    if (bSelfCastOnDoubleTap && TimeWaited <= SelfCastWindow && Cone)
    {
        Cone->ConfirmOnSelf();      // the self-cast reaches the server as target data
        return;
    }
    Super::OnTargetRepressed(TimeWaited);   // otherwise: free cancel
}

void AZL_GATA_ConeSingleTarget::ConfirmTargeting()
{
    if (SourceActor) PerformTrace(SourceActor);   // Instant confirms before the first tick

    if (CurrentTarget.IsValid())
    {
        Super::ConfirmTargeting();
        return;
    }
    if (bSelfCastWithoutTarget)
    {
        ConfirmOnSelf();
        return;
    }

    // Instant confirms once and Quick confirms on release: neither gets another try.
    const UBase_GA_TargetActors* TargetAbility = Cast<UBase_GA_TargetActors>(OwningAbility);
    if (TargetAbility && TargetAbility->TargetConfirmationStyle != EGASTargetConfirmationStyle::Confirm)
    {
        CancelTargeting();
        return;
    }

    // Confirm style: LocalInputConfirm clears its callbacks before broadcasting, so bind again for the next click.
    if (GenericDelegateBoundASC)
    {
        GenericDelegateBoundASC->GenericLocalConfirmCallbacks.AddUniqueDynamic(this, &AZL_GATA_ConeSingleTarget::ConfirmTargeting);
    }
}` },
    { type: 'callout', title: 'A GAS gotcha', text: 'When a confirm click lands on an invalid target in Confirm style, the player should keep aiming. But GAS\'s `LocalInputConfirm` clears all confirm callbacks before broadcasting, so the second click went nowhere. The target actor re-binds itself after an invalid confirm.' },

    { type: 'h', text: 'Server re-checks, with slack' },
    { type: 'p', text: 'The client produces the target, so the server can\'t just trust it. `CanConfirmTarget` runs on both machines before the ability commits, using the same rules plus a little slack, because on the server the aim and the target\'s position lag slightly behind what the client saw:' },
    { type: 'code', language: 'cpp', caption: 'GAS/ZL_BaseConeTargetAbility.cpp · CanConfirmTarget (excerpt)', code:
`bool UZL_BaseConeTargetAbility::CanConfirmTarget(const FGameplayAbilityTargetDataHandle& Data)
{
    AZeroLockCharacter* Hero = Cast<AZeroLockCharacter>(GetAvatarActorFromActorInfo());
    AZeroLockCharacter* Target = GetTargetFromData(Data);
    if (!Hero || !Target || !IsTargetAllowed(Target)) return false;

    if (Target == Hero)
    {
        return AllowsSelfCast() && !Hero->bIsDead;
    }

    // The cone again, with slack: on the server the aim and the target's position lag the client's a little.
    const bool bValid = AZL_GATA_ConeSingleTarget::IsValidConeTarget(Hero, Target, Hero->GetPawnViewLocation(),
        GetHeroAimDirection(),
        Range.GetValueAtLevel(GetAbilityLevel()) * GetAbilityRangeScale() + ServerRangeSlack,   // +150 cm
        ConeHalfAngle + ServerAngleSlack,                                                        // +8°
        TargetTeam);
    if (!bValid) return false;

    // Server only: enemies who became untouchable since the client aimed.
    if (HasAuthority(&CurrentActivationInfo) && !Hero->IsOnSameTeam(Target))
    {
        UBaseCharAbilitySystemComponent* HeroASC = Hero->GetMyAbilitySystemComp();
        if (!HeroASC || HeroASC->IsUntouchable(Target->GetMyAbilitySystemComp())) return false;
    }
    return true;
}` },
    { type: 'p', text: 'The surface version does the same: surface angle (read from the target actor class\'s defaults, so a Blueprint tweak applies to both sides), range plus slack, and the ability\'s own `GetPlacementTransform`. Returning false is a free cancel, because it runs before the commit.' },

    { type: 'h', text: 'Using it: the item actives' },
    { type: 'p', text: 'The ally/enemy and ground active items show how little an ability has to write. They configure the base from the item data when granted, and override the one "confirmed" hook:' },
    { type: 'code', language: 'cpp', caption: 'Items/ZL_GA_ActiveItem.cpp', code:
`void UZL_GA_ActiveItem_Target::OnGiveAbility(const FGameplayAbilityActorInfo* ActorInfo, const FGameplayAbilitySpec& Spec)
{
    Super::OnGiveAbility(ActorInfo, Spec);
    Item = ZLActiveItem::SetUpAbility(*this, Spec);
    if (Item)
    {
        const bool bAlly = Item->Active.Target == EZL_ActiveItemTarget::Ally;
        Range.SetValue(Item->Active.Range);
        TargetTeam = bAlly ? EZL_ConeTargetTeam::Allies : EZL_ConeTargetTeam::Enemies;
        bSelfCastOnDoubleTap = bAlly;      // ally items can always be used on yourself
        bSelfCastWithoutTarget = bAlly;
    }
}

void UZL_GA_ActiveItem_Target::ConeTargetConfirmed(AZeroLockCharacter* Target, const FGameplayAbilityTargetDataHandle& Data)
{
    if (Target)
    {
        ZLActiveItem::Execute(this, Item, Cast<AZeroLockCharacter>(GetAvatarActorFromActorInfo()), Target, Target->GetActorLocation());
    }
    Super::ConeTargetConfirmed(Target, Data);   // ends the ability
}

void UZL_GA_ActiveItem_Ground::PlacementConfirmed(const FHitResult& Hit, const FTransform& Placement,
                                                  const FGameplayAbilityTargetDataHandle& Data)
{
    ZLActiveItem::Execute(this, Item, Cast<AZeroLockCharacter>(GetAvatarActorFromActorInfo()), nullptr, Hit.ImpactPoint);
    Super::PlacementConfirmed(Hit, Placement, Data);
}` },
    { type: 'table', headers: ['Base', 'Override to customise'], rows: [
      ['UZL_BaseSurfaceTargetAbility', '`GetPlacementTransform` (where and whether), `GetPreviewBox` (preview size), `PlacementConfirmed` (do the thing)'],
      ['UZL_BaseConeTargetAbility', '`IsTargetAllowed` (extra rules, also used while aiming), `ConeTargetConfirmed` (do the thing)'],
    ]},

    { type: 'h', text: 'What I took away' },
    { type: 'list', items: [
      '**One rule, every caller.** Preview, client confirm and server check all run the same placement and cone functions, so what you see is what the server accepts.',
      '**Commit after confirm.** Cancelling an aim should never cost a cooldown.',
      '**Slack, not trust.** The server re-checks everything, with small tolerances for latency.',
      '**Keep targeting separate from effects.** Abilities only describe what happens to the target; aiming, previews and networking are shared.',
    ]},
  ],
}
