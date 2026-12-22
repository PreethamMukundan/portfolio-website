// ZeroLock mechanic post. Block types: see src/components/ArticleBlocks.jsx

export default {
  id: 'mover-movement',
  title: 'Rebuilding Hero Movement on Unreal\'s Mover Plugin (v2)',
  subtitle: 'Moving from the Character Movement Component to Mover: predicted input, rollback-safe sync state, layered moves, and a stamina system that never desyncs.',
  description: 'ZeroLock\'s second movement system, rebuilt on UE 5.8\'s Mover plugin: custom input and sync state, layered-move dashes, predicted stamina, and a "safe latch" API so GAS abilities can move heroes without rollbacks.',
  featured: false,
  readTime: '11 min read',
  tags: ['Unreal Engine 5', 'C++', 'Mover', 'Network Prediction', 'Rollback', 'GAS'],
  media: [],
  blocks: [
    { type: 'p', text: 'The first movement system in **ZeroLock** was a custom Character Movement Component (see the v1 post). It worked, but every new feature fought CMC: compressed flags ran out, ability-driven moves (pulls, knockbacks, dashes from abilities) were hard to predict, and each new piece of state needed hand-written save and restore code.' },
    { type: 'p', text: 'So I rebuilt it on **Mover**, Unreal\'s newer movement plugin built on the Network Prediction framework. Heroes are now Mover pawns, not `ACharacter`s, and the movement set grew: multi-jump, dash with stamina, slide, mantle, wall bounce, melee lunge, ziplines, plus status-driven modes like rooted and floating.' },

    { type: 'h', text: 'The stack' },
    { type: 'table', headers: ['Layer', 'Role'], rows: [
      ['AZeroLockCharacter', 'The hero: GAS, inventory, HUD hooks'],
      ['AZeroMoverPawn', 'APawn + IMoverInputProducerInterface: turns Enhanced Input into Mover input every sim tick'],
      ['UZeroMoverComponent', 'UCharacterMoverComponent subclass: pre-simulation logic (dash, jumps, mantle, stamina, ability moves)'],
      ['Movement modes', 'Walking, Falling, Sliding, Melee, Ziplining, Locked, Floating, each a UBaseMovementMode'],
      ['Transitions', 'Slide, Melee and Zipline transitions, checked every tick in every mode'],
    ]},
    { type: 'p', text: 'Network prediction runs at a **fixed 60 Hz** tick. Simulated proxies (other players) are interpolated with a 100 ms buffer, and the owning client predicts and rolls back on correction.' },

    { type: 'h', text: 'Input is data, not function calls' },
    { type: 'p', text: 'In Mover, the client doesn\'t call "Dash()". It produces an **input command** each sim tick, and both client and server simulate from that same command. ZeroLock adds its own input struct next to the engine\'s defaults:' },
    { type: 'code', language: 'cpp', caption: 'Mover/ZeroMoverPawn.cpp · ProduceInput_Implementation (abridged)', code:
`void AZeroMoverPawn::ProduceInput_Implementation(int32 SimTimeMs, FMoverInputCmdContext& InputCmdResult)
{
    FCharacterDefaultInputs& DefaultInputs =
        InputCmdResult.InputCollection.FindOrAddMutableDataByType<FCharacterDefaultInputs>();

    // Stunned: none of the player's own movement (forced moves below still go through).
    if (MoverComponent && MoverComponent->IsStunned())
    {
        CachedMoveInput = FVector2D::ZeroVector;
        bLocalJumpPressed = false;
        bWantsToDashLatch = false;
        // ...
    }

    const bool bJumpDown = bLocalJumpPressed || bJumpTapQueued;
    DefaultInputs.bIsJumpJustPressed = !bWasJumpPressedLastFrame && bJumpDown;
    DefaultInputs.bIsJumpPressed = bJumpDown;
    bWasJumpPressedLastFrame = bJumpDown;

    // Camera-relative move direction.
    FVector ControlVector = FVector::ZeroVector;
    if (Controller && !CachedMoveInput.IsZero())
    {
        const FRotator YawRotation(0, Controller->GetControlRotation().Yaw, 0);
        ControlVector = FRotationMatrix(YawRotation).GetUnitAxis(EAxis::X) * CachedMoveInput.Y
                      + FRotationMatrix(YawRotation).GetUnitAxis(EAxis::Y) * CachedMoveInput.X;
        ControlVector.Normalize();
        // Slows shorten the input: Mover's desired speed is MaxSpeed x input length, so it's predicted too.
        ControlVector *= MoverComponent->GetMoveSpeedMultiplier();
    }
    DefaultInputs.SetMoveInput(EMoveInputType::DirectionalIntent, ControlVector);

    // Yaw only: the body turns with the camera but never pitches.
    DefaultInputs.ControlRotation = Controller->GetControlRotation();
    DefaultInputs.OrientationIntent = FRotator(0.f, DefaultInputs.ControlRotation.Yaw, 0.f).Vector();

    FZeroMovementInputs& ZeroInputs = InputCmdResult.InputCollection.FindOrAddMutableDataByType<FZeroMovementInputs>();
    ZeroInputs.bWantsToCrouch = bCachedWantsToCrouch;
    ZeroInputs.bCustomJumpJustPressed = DefaultInputs.bIsJumpJustPressed;
    ZeroInputs.bWantsToDash = bWantsToDashLatch;
    ZeroInputs.bWantsToMelee = bWantsToHeavyMelee;
    // ...zipline, ability moves, rooted / floating flags sampled from GAS tags...
}` },
    { type: 'p', text: 'Status effects from GAS (rooted, slowed, floating) are **sampled into the input**, not read inside the simulation. That way the client and server simulate from exactly the same data even though tags replicate at different times.' },

    { type: 'h', text: 'Sync state that rolls back' },
    { type: 'p', text: 'Anything that must survive a rollback lives in the **sync state**: stamina, air jumps and dashes used, time left on a dash. Mover snapshots it every tick, compares it with the server\'s, and resimulates on a mismatch. `ShouldReconcile` decides what counts as a mismatch, and cosmetic counters (used to trigger animations) are deliberately left out so they never cause a correction:' },
    { type: 'code', language: 'cpp', caption: 'Public/Mover/ZeroMovementData.h · FZeroMoverSimState (excerpt)', code:
`USTRUCT(BlueprintType)
struct FZeroMoverSimState : public FMoverDataStructBase
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadOnly) float Stamina = -1.f;   // filled from max stamina on the first tick
    UPROPERTY(BlueprintReadOnly) int32 AirJumpsUsed = 0;
    UPROPERTY(BlueprintReadOnly) int32 AirDashesUsed = 0;
    UPROPERTY(BlueprintReadOnly) float DashRemainingMs = 0.f;   // jumps are ignored while > 0
    UPROPERTY(BlueprintReadOnly) bool  bWasSliding = false;

    // Cosmetic event counters for the anim: roll back with the state, never reconciled.
    UPROPERTY(BlueprintReadOnly) uint8 MantleCount = 0;
    UPROPERTY(BlueprintReadOnly) uint8 WallJumpCount = 0;

    virtual bool ShouldReconcile(const FMoverDataStructBase& AuthorityState) const override
    {
        const FZeroMoverSimState* Auth = static_cast<const FZeroMoverSimState*>(&AuthorityState);
        return !FMath::IsNearlyEqual(Stamina, Auth->Stamina, 0.05f)
            || AirJumpsUsed != Auth->AirJumpsUsed
            || AirDashesUsed != Auth->AirDashesUsed
            || !FMath::IsNearlyEqual(DashRemainingMs, Auth->DashRemainingMs, 1.f)
            || bWasSliding != Auth->bWasSliding;
    }

    virtual void Interpolate(const FMoverDataStructBase& From, const FMoverDataStructBase& To, float Pct) override
    {
        const FZeroMoverSimState* A = static_cast<const FZeroMoverSimState*>(&From);
        const FZeroMoverSimState* B = static_cast<const FZeroMoverSimState*>(&To);
        Stamina = FMath::Lerp(A->Stamina, B->Stamina, Pct);   // smooth for the HUD
        AirJumpsUsed = B->AirJumpsUsed;                       // discrete values snap
        // ...
    }
};` },

    { type: 'h', text: 'Predicted stamina' },
    { type: 'p', text: 'Dashes and air jumps cost stamina, and stamina has to be predicted: if the client thought it had a charge and the server disagreed, the dash would snap back. Spending is checked against the **start-of-step** value plus whatever this step already spent, then committed at the end of the step into the sync state:' },
    { type: 'code', language: 'cpp', caption: 'Mover/ZeroMoverComponent.cpp · TrySpendStamina', code:
`bool UZeroMoverComponent::TrySpendStamina(float Cost)
{
    if (!bUseStamina || Cost <= 0.f) return true;

    // Start-of-step stamina, never the live sync state: that's stale while resimulating.
    if (GetStartStamina() - PendingStaminaSpend + KINDA_SMALL_NUMBER < Cost)
    {
        return false;
    }
    PendingStaminaSpend += Cost;   // written to FZeroMoverSimState in HandlePostMovement
    return true;
}` },
    { type: 'callout', title: 'The rule that fixed most rollbacks', text: 'Inside the simulation, read velocity, location and stamina from the **start of the step**, cached from the previous step\'s end state. The live sync state is stale during resimulation and when several sim steps run in one frame. Each rule like this came from a rollback I recorded in a real play session.' },

    { type: 'h', text: 'Dash as a layered move' },
    { type: 'p', text: 'Mover has **layered moves**: temporary velocity contributions that sit on top of the active mode. The dash is one, which means it works the same from walking, sliding or mid-air, and it rolls back cleanly. On the ground it also eases out to walking speed, because Walking otherwise brakes 1500 cm/s down to 800 in about 30 ms and the dash felt like hitting a wall:' },
    { type: 'code', language: 'cpp', caption: 'Mover/ZeroMoverComponent.cpp · HandleDashInputs', code:
`float UZeroMoverComponent::HandleDashInputs(const FCharacterDefaultInputs& DefaultInputs,
                                            const FZeroMovementInputs& ZeroInputs, const FName& CurrentMode)
{
    const bool bSliding = CurrentMode == TEXT("Sliding");
    const bool bOnGround = bSliding || CurrentMode == DefaultModeNames::Walking;

    TSharedPtr<FZeroLayeredMove_Dash> DashMove = MakeShared<FZeroLayeredMove_Dash>();

    // Move input, else where we're looking (from input, so client and server agree).
    const FVector MoveIntent = DefaultInputs.GetMoveInput();
    FVector DashDirection = MoveIntent.IsNearlyZero() ? ZeroInputs.LookDir.Vector().GetSafeNormal2D()
                                                      : MoveIntent.GetSafeNormal();

    // Cosmetics only on real steps, never during resimulation.
    if (!GetWorld()->IsNetMode(NM_DedicatedServer) && !bStepIsResimulating)
    {
        PlayDirectionalDashMontage(DashDirection);
    }

    DashMove->Velocity = DashDirection * DashSpeed;
    DashMove->DurationMs = DashDuration * 1000.f;

    if (bOnGround && GroundDashEaseOutDuration > 0.f)
    {
        const UCommonLegacyMovementSettings* Settings = FindSharedSettings<UCommonLegacyMovementSettings>();
        DashMove->EaseOutMs = GroundDashEaseOutDuration * 1000.f;
        DashMove->ExitSpeed = Settings ? Settings->MaxSpeed : 0.f;
        if (bSliding)
        {
            // Sliding has no speed cap: hand back at least the slide speed we came in with.
            DashMove->ExitSpeed = FMath::Max(DashMove->ExitSpeed, GetSimStartVelocity().Size2D());
        }
        DashMove->DurationMs += DashMove->EaseOutMs;
    }

    QueueLayeredMove(DashMove);
    return DashMove->DurationMs;
}` },

    { type: 'h', text: 'Letting GAS move heroes: the "safe latch" API' },
    { type: 'p', text: 'Abilities constantly move heroes: a grapple pulls you, a knockback pushes an enemy, a teleport moves you through a door. Calling into the simulation from an ability would bypass prediction. Instead, abilities **request** a move; the request is latched and copied into the next input command, so it\'s predicted and replayed like any other input:' },
    { type: 'code', language: 'cpp', caption: 'Mover/ZeroMoverComponent.cpp', code:
`void UZeroMoverComponent::RequestSafeAbilityMove(FVector Velocity, float Duration)
{
    // On the server, a remote client's pawn takes these from the client's input instead.
    if (ShouldIgnoreServerLatch()) return;

    bLatchedAbilityMove = true;
    LatchedAbilityVelocity = Velocity;
    LatchedAbilityDuration = Duration;   // ProduceInput copies this into FZeroMovementInputs
}` },
    { type: 'list', items: [
      '`RequestSafeAbilityMove` / `RequestSafeDynamicAbilityMove`: velocity or move-to-actor for a duration',
      '`RequestSafePullTo`, `RequestSafeStop`, `RequestSafeRelease`: pulls, hard stops, leaving a locked mode',
      '`RequestSafeTeleport`: with a distance check, plus an explicit authorization step for long teleports',
    ]},
    { type: 'p', text: 'The owning client must make the same request the server does, which is exactly how GAS local prediction already works, so abilities and movement predict together.' },

    { type: 'h', text: 'Smoothing and facing' },
    { type: 'p', text: 'Early Mover heroes jittered whenever the camera turned. The cause: the controller set the actor\'s yaw every frame, the simulation turned it toward its own intent and wrote it back, and smoothing then fought both. The fix was to make **Mover the only owner of yaw**: controller yaw rotation off, the input sends a yaw-only orientation intent, and turning is instant. Smoothing then only offsets the **mesh** between 60 Hz steps, and the pawn shifts the spring arm by the same offset so the camera doesn\'t step either.' },

    { type: 'h', text: 'What changed going from CMC to Mover' },
    { type: 'table', headers: ['', 'CMC (v1)', 'Mover (v2)'], rows: [
      ['Extra input', 'Compressed flag bits', 'Custom input struct, any size'],
      ['Extra state', 'Hand-written saved move save/restore', 'Sync state with ShouldReconcile and Interpolate'],
      ['Ability moves', 'Root motion sources, hard to predict', 'Latched requests in the input stream'],
      ['Dash', 'Velocity impulse in a custom flow', 'Layered move, works from any mode'],
      ['New mode', 'New Phys* function + enum value + switch case', 'New UBaseMovementMode class + transition'],
    ]},

    { type: 'h', text: 'What I took away' },
    { type: 'list', items: [
      '**Put every decision in the input.** If it changes movement, it should be in the command both sides simulate.',
      '**Read start-of-step state.** Live state lies during resimulation.',
      '**Separate cosmetics from simulation.** Cosmetic counters roll back but never reconcile; montages never play during resimulation.',
      '**Give gameplay a narrow door into movement.** The safe-latch API is the only way abilities move heroes, and that\'s why they predict.',
    ]},
  ],
}
