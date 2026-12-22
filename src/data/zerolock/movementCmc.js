// ZeroLock mechanic post. Block types: see src/components/ArticleBlocks.jsx

export default {
  id: 'movement-system',
  title: 'Advanced Movement on the Character Movement Component (v1)',
  subtitle: 'Dash, slide, mantle, wall bounce and ziplines as networked, client-predicted custom movement modes in C++.',
  description: 'The first version of ZeroLock\'s hero movement: a custom CharacterMovementComponent with predicted dash, slide, mantle, wall bounce and ziplines, built on saved moves and custom physics modes.',
  featured: false,
  readTime: '9 min read',
  tags: ['Unreal Engine 5', 'C++', 'Character Movement', 'Networking', 'Client Prediction'],
  media: ['/assets/videos/ZeroLock/ZeroLock_MovementV.mp4'],
  blocks: [
    { type: 'p', text: 'Movement is the core of a hero shooter like **ZeroLock**. The first version of its hero movement was a custom `UCharacterMovementComponent`, built entirely in C++ with full client prediction: **dash, slide, mantle, wall bounce and ziplines**.' },
    { type: 'callout', title: 'This is v1', text: 'ZeroLock has since moved to Unreal\'s new **Mover** plugin (see the Mover post). This post covers the original Character Movement Component version, which is still a good reference for how CMC prediction works.' },

    { type: 'h', text: 'How CMC prediction works, in one paragraph' },
    { type: 'p', text: 'The owning client simulates its own movement immediately, records each frame as a **saved move**, and sends the moves to the server. The server replays them and, if its result differs, sends a correction; the client then rewinds and replays its unacknowledged moves. Anything that affects movement (holding sprint, pressing dash) has to be inside the saved move, or the server and client will disagree and the player will rubber-band.' },

    { type: 'h', text: 'Custom movement modes' },
    { type: 'code', language: 'cpp', caption: 'Public/ZeroBaseCharacterMovementComp.h', code:
`UENUM(BlueprintType)
enum ECustomMovementMode
{
    CMOVE_None        UMETA(DisplayName = "None"),
    CMOVE_Slide       UMETA(DisplayName = "Slide"),
    CMOVE_Zipline     UMETA(DisplayName = "Zipline"),
    CMOVE_Melee       UMETA(DisplayName = "Melee"),
    CMOVE_To_Location UMETA(DisplayName = "To_Location"),
    CMOVE_Max         UMETA(Hidden),
};

void UZeroBaseCharacterMovementComp::PhysCustom(float DeltaTime, int32 Iterations)
{
    Super::PhysCustom(DeltaTime, Iterations);
    switch (CustomMovementMode)
    {
    case CMOVE_Slide:   PhysSlide(DeltaTime, Iterations);   break;
    case CMOVE_Zipline: PhysZipline(DeltaTime, Iterations); break;
    case CMOVE_Melee:   PhysMelee(DeltaTime, Iterations);   break;
    default: UE_LOG(LogTemp, Fatal, TEXT("Invalid movement mode"));
    }
}` },

    { type: 'h', text: 'Extending the saved move' },
    { type: 'p', text: 'Sprint and dash intent are packed into the saved move\'s **compressed flags**, a few spare bits the engine already sends with every move. The client copies its "safe" state into the move; the server unpacks the flags before simulating:' },
    { type: 'code', language: 'cpp', caption: 'Private/ZeroBaseCharacterMovementComp.cpp · FSavedMove_Zero', code:
`bool FSavedMove_Zero::CanCombineWith(const FSavedMovePtr& NewMove, ACharacter* InCharacter, float MaxDelta) const
{
    const FSavedMove_Zero* NewZeroMove = static_cast<FSavedMove_Zero*>(NewMove.Get());

    // Two moves can only be merged if the extra input didn't change between them.
    if (Saved_bWantsToSprint != NewZeroMove->Saved_bWantsToSprint) return false;
    if (Saved_bWantsToDash != NewZeroMove->Saved_bWantsToDash) return false;

    return FSavedMove_Character::CanCombineWith(NewMove, InCharacter, MaxDelta);
}

uint8 FSavedMove_Zero::GetCompressedFlags() const
{
    uint8 Result = Super::GetCompressedFlags();
    if (Saved_bWantsToSprint)   Result |= FLAG_Sprint;   // 0x10, a spare custom bit
    if (Saved_bWantsToDash)     Result |= FLAG_Dash;     // 0x20
    if (Saved_bPressedZeroJump) Result |= FLAG_JumpPressed;
    return Result;
}

void FSavedMove_Zero::SetMoveFor(ACharacter* C, float InDeltaTime, FVector const& NewAccel,
                                 FNetworkPredictionData_Client_Character& ClientData)
{
    FSavedMove_Character::SetMoveFor(C, InDeltaTime, NewAccel, ClientData);
    const auto* CMC = Cast<UZeroBaseCharacterMovementComp>(C->GetCharacterMovement());

    Saved_bWantsToSprint    = CMC->Safe_bWantsToSprint;
    Saved_bPrevWantsToCrouch = CMC->Safe_bPrevWantsToCrouch;
    Saved_bWantsToDash      = CMC->Safe_bWantsToDash;
}

// Server side: read the flags back before simulating the move.
void UZeroBaseCharacterMovementComp::UpdateFromCompressedFlags(uint8 Flags)
{
    Super::UpdateFromCompressedFlags(Flags);
    Safe_bWantsToSprint = (Flags & FSavedMove_Zero::FLAG_Sprint) != 0;
    Safe_bWantsToDash   = (Flags & FSavedMove_Zero::FLAG_Dash) != 0;
}` },

    { type: 'h', text: 'Deciding what happens each frame' },
    { type: 'p', text: '`UpdateCharacterStateBeforeMovement` runs on both client and server before physics. A jump press tries a mantle first, then a wall bounce, then a normal jump; dash and slide entry are checked here too. The server gives remote clients a little tolerance so normal jitter doesn\'t reject a valid slide, and rejects dashes that arrive faster than the cooldown allows:' },
    { type: 'code', language: 'cpp', caption: 'ZeroBaseCharacterMovementComp.cpp · UpdateCharacterStateBeforeMovement', code:
`if (ZeroCharacter_Owner->bPressedZeroJump)
{
    if (TryMantle())
    {
        ZeroCharacter_Owner->StopJumping();
    }
    else if (TryWallBounce())
    {
        ZeroCharacter_Owner->StopJumping();
        Proxy_bWallBounce = !Proxy_bWallBounce;   // replicated toggle: plays the effect on other clients
    }
    else
    {
        CharacterOwner->bPressedJump = true;
        CharacterOwner->CheckJumpInput(DeltaSeconds);
    }
    ZeroCharacter_Owner->bPressedZeroJump = false;
}

const bool bAuthProxy = CharacterOwner->HasAuthority() && !CharacterOwner->IsLocallyControlled();
if (Safe_bWantsToDash && CanDash())
{
    if (!bAuthProxy || GetWorld()->GetTimeSeconds() - DashStartTime > AuthDashCoolDownDuration)
    {
        PerformDash();
        Safe_bWantsToDash = false;
        Proxy_bDashStart = !Proxy_bDashStart;
    }
    else
    {
        UE_LOG(LogTemp, Warning, TEXT("Tried Cheating Dash"));
    }
}

if (MovementMode == MOVE_Walking && bWantsToCrouch && Safe_bPrevWantsToCrouch)
{
    // Give the server a 50 unit tolerance so jitter doesn't cause a rejection.
    const float RequiredSpeed = CharacterOwner->IsLocallyControlled() ? SlideMinSpeed : SlideMinSpeed - 50.f;
    FHitResult Surface;
    if (Velocity.SizeSquared() > FMath::Square(RequiredSpeed) && GetSlideSurface(Surface))
    {
        SetMovementMode(MOVE_Custom, CMOVE_Slide);
    }
}` },

    { type: 'h', text: 'Dash' },
    { type: 'code', language: 'cpp', caption: 'ZeroBaseCharacterMovementComp.cpp · PerformDash', code:
`void UZeroBaseCharacterMovementComp::PerformDash()
{
    DashStartTime = GetWorld()->GetTimeSeconds();

    // Dash where the player is steering, or forward with no input; slight upward lift.
    const FVector DashDirection =
        (Acceleration.IsNearlyZero() ? UpdatedComponent->GetForwardVector() : Acceleration).GetSafeNormal2D();
    Velocity = DashImpulse * (DashDirection + FVector::UpVector * 0.25f);

    const FQuat NewRot = FRotationMatrix::MakeFromXZ(DashDirection, FVector::UpVector).ToQuat();
    FHitResult Hit;
    SafeMoveUpdatedComponent(FVector::ZeroVector, NewRot, false, Hit);

    SetMovementMode(MOVE_Falling);
    DashStartDelegate.Broadcast();
}` },

    { type: 'h', text: 'Slide physics' },
    { type: 'p', text: 'Slide is a custom physics mode: extra gravity pulls you down slopes, steering is limited to side-to-side, low friction keeps momentum, and the capsule is rotated to the surface. It exits when the surface disappears or speed drops below the minimum:' },
    { type: 'code', language: 'cpp', caption: 'ZeroBaseCharacterMovementComp.cpp · PhysSlide', code:
`void UZeroBaseCharacterMovementComp::PhysSlide(float DeltaTime, int32 Iterations)
{
    if (DeltaTime < MIN_TICK_TIME) return;
    RestorePreAdditiveRootMotionVelocity();

    const float ExitSpeed = CharacterOwner->IsLocallyControlled() ? SlideMinSpeed : SlideMinSpeed - 50.f;
    FHitResult SurfaceHit;
    if (!GetSlideSurface(SurfaceHit) || Velocity.SizeSquared() < FMath::Square(ExitSpeed))
    {
        SetMovementMode(MOVE_Walking);
        StartNewPhysics(DeltaTime, Iterations);
        return;
    }

    Velocity += SlideGravityForce * FVector::DownVector * DeltaTime;

    // Only allow strafing input while sliding.
    if (FMath::Abs(Acceleration.GetSafeNormal() | UpdatedComponent->GetRightVector()) > .5f)
        Acceleration = Acceleration.ProjectOnTo(UpdatedComponent->GetRightVector());
    else
        Acceleration = FVector::ZeroVector;

    if (!HasRootMotionSources() && !CurrentRootMotion.HasOverrideVelocity())
    {
        CalcVelocity(DeltaTime, SlideFriction, true, GetMaxBrakingDeceleration());
    }
    ApplyRootMotionToVelocity(DeltaTime);

    // Move along the surface, facing the direction of travel.
    Iterations++;
    const FVector OldLocation = UpdatedComponent->GetComponentLocation();
    const FVector Adjusted = Velocity * DeltaTime;
    const FVector VelPlaneDir = FVector::VectorPlaneProject(Velocity, SurfaceHit.Normal).GetSafeNormal();
    const FQuat NewRot = FRotationMatrix::MakeFromXZ(VelPlaneDir, SurfaceHit.Normal).ToQuat();
    FHitResult Hit(1.f);
    SafeMoveUpdatedComponent(Adjusted, NewRot, true, Hit);
    if (Hit.Time < 1.f)
    {
        HandleImpact(Hit, DeltaTime, Adjusted);
        SlideAlongSurface(Adjusted, 1.f - Hit.Time, Hit.Normal, Hit, true);
    }

    if (!bJustTeleported && !HasAnimRootMotion() && !CurrentRootMotion.HasOverrideVelocity())
    {
        Velocity = (UpdatedComponent->GetComponentLocation() - OldLocation) / DeltaTime;
    }
}` },

    { type: 'h', text: 'Mantle' },
    { type: 'p', text: 'Mantling is a sequence of traces: up to six stepped forward traces find a wall, angle checks reject slopes and walls you aren\'t facing, a downward trace finds the ledge top, and a capsule overlap makes sure you\'d fit. Then a **root motion source** moves the character onto the ledge, which CMC already knows how to predict:' },
    { type: 'code', language: 'cpp', caption: 'ZeroBaseCharacterMovementComp.cpp · TryMantle (abridged)', code:
`// 1. Find a wall in front, stepping the trace up the capsule.
FVector FrontStart = BaseLoc + FVector::UpVector * (MaxStepHeight - 1);
for (int i = 0; i < 6; i++)
{
    if (GetWorld()->LineTraceSingleByProfile(FrontHit, FrontStart, FrontStart + Fwd * CheckDistance, "BlockAll", Params)) break;
    FrontStart += FVector::UpVector * (2.f * CapHH() - (MaxStepHeight - 1)) / 5;
}
if (!FrontHit.IsValidBlockingHit()) return false;

// 2. The wall must be steep enough and roughly facing us.
const float CosWallSteepnessAngle = FrontHit.Normal | FVector::UpVector;
if (FMath::Abs(CosWallSteepnessAngle) > CosMMWSA || (Fwd | -FrontHit.Normal) < CosMMAA) return false;

// 3. Trace down from above the wall to find the ledge, then check its height and slope.
// ...
if (!SurfaceHit.IsValidBlockingHit() || (SurfaceHit.Normal | FVector::UpVector) < CosMMSA) return false;

// 4. Will the capsule fit on top?
const FVector ClearCapLoc = SurfaceHit.Location + Fwd * CapR() + FVector::UpVector * (CapHH() + 1 + CapR() * 2 * SurfaceSin);
if (GetWorld()->OverlapAnyTestByProfile(ClearCapLoc, FQuat::Identity, "BlockAll", CapShape, Params)) return false;

// 5. Move there with a predicted root motion source.
TransitionRMS = MakeShared<FRootMotionSource_MoveToForce>();
TransitionRMS->AccumulateMode = ERootMotionAccumulateMode::Override;
TransitionRMS->Duration = FMath::Clamp(TransDistance / 500.f, .1f, .25f);
TransitionRMS->StartLocation = UpdatedComponent->GetComponentLocation();
TransitionRMS->TargetLocation = ClearCapLoc;
Velocity = FVector::ZeroVector;
SetMovementMode(MOVE_Flying);
TransitionRMS_ID = ApplyRootMotionSource(TransitionRMS);
return true;` },

    { type: 'h', text: 'Wall bounce' },
    { type: 'code', language: 'cpp', caption: 'ZeroBaseCharacterMovementComp.cpp · TryWallBounce', code:
`bool UZeroBaseCharacterMovementComp::TryWallBounce()
{
    if (!IsMovementMode(MOVE_Falling)) return false;

    // A slightly wider sweep on the server, so a bounce the client predicted isn't rejected.
    const float SweepMultiplier = CharacterOwner->IsLocallyControlled() ? 1.25f : 1.5f;
    const FCollisionShape CapShape = FCollisionShape::MakeCapsule(CapR() * SweepMultiplier, CapHH() / 2);
    const FVector Location = UpdatedComponent->GetComponentLocation();

    FHitResult WallHit;
    if (GetWorld()->SweepSingleByChannel(WallHit, Location, Location, FQuat::Identity, ECC_WorldStatic, CapShape,
                                         ZeroCharacter_Owner->GetIgnoreCharacterParams()))
    {
        Velocity = (WallHit.ImpactNormal.GetSafeNormal() + FVector::UpVector) * WallBounceImpluse;
        WallBounceDelegate.Broadcast();
        SetMovementMode(MOVE_Falling);
        return true;
    }
    return false;
}` },

    { type: 'h', text: 'Ziplines' },
    { type: 'p', text: 'The zipline mode follows a spline: each frame it finds the rider\'s distance along the cable, steps toward a point ahead in the travel direction, faces along the cable, and drops back to Falling at either end or on a dash or crouch:' },
    { type: 'code', language: 'cpp', caption: 'ZeroBaseCharacterMovementComp.cpp · PhysZipline', code:
`void UZeroBaseCharacterMovementComp::PhysZipline(float DeltaTime, int32 Iterations)
{
    if (DeltaTime < MIN_TICK_TIME || !ZiplineSplineComp) return;

    if (Safe_bWantsToDash || bWantsToCrouch)   // let go
    {
        SetMovementMode(MOVE_Falling);
        StartNewPhysics(DeltaTime, Iterations);
        return;
    }

    const float Length   = ZiplineSplineComp->GetSplineLength();
    const float Distance = ZiplineSplineComp->GetDistanceAlongSplineAtLocation(CharLocation(), ESplineCoordinateSpace::World);
    if ((bZiplineMoveingToEnd && Length <= Distance) || (!bZiplineMoveingToEnd && Distance <= 0.f))
    {
        SetMovementMode(MOVE_Falling);   // reached the end
        StartNewPhysics(DeltaTime, Iterations);
        return;
    }

    const float Step = bZiplineMoveingToEnd ? ZiplineSpeed : -ZiplineSpeed;
    const FVector Target = ZiplineSplineComp->GetLocationAtDistanceAlongSpline(Distance + Step, ESplineCoordinateSpace::World);
    const FVector Adjusted = (Target - CharLocation()).GetSafeNormal() * DeltaTime * ZiplineSpeed;

    FVector Facing = ZiplineSplineComp->GetDirectionAtDistanceAlongSpline(Distance, ESplineCoordinateSpace::World);
    Facing.Z = 0;
    if (!bZiplineMoveingToEnd) Facing *= -1;

    const FVector OldLocation = UpdatedComponent->GetComponentLocation();
    FHitResult Hit(1.f);
    SafeMoveUpdatedComponent(Adjusted, FRotationMatrix::MakeFromXZ(Facing, FVector::UpVector).ToQuat(), true, Hit);
    Velocity = (UpdatedComponent->GetComponentLocation() - OldLocation) / DeltaTime;
}` },

    { type: 'h', text: 'What I learned, and why I moved on' },
    { type: 'list', items: [
      '**Everything that affects movement must be in the saved move.** Every desync I hit came from state that lived outside it.',
      '**Give the server tolerance, not trust.** Small allowances (slide speed, wall sweep radius) remove false corrections; cooldown checks stop cheating.',
      '**Root motion sources are the easy path for scripted moves** like mantles, because CMC already predicts them.',
      '**CMC\'s limits showed up fast.** Compressed flags run out, ability-driven moves (pulls, knockbacks, dashes from GAS) are awkward to predict, and every new state needs hand-written save/restore code. That\'s what led to the Mover rewrite.',
    ]},
  ],
}
