// ZeroLock mechanic post. Block types: see src/components/ArticleBlocks.jsx

export default {
  id: 'character-selector',
  title: 'Character Selector: State-Driven MVVM With a 3D Preview',
  subtitle: 'A game instance subsystem owns the state, the UI only writes intent, and a render-target actor turns state into visuals.',
  description: 'A hero select screen built on a state-driven view model: a subsystem loads heroes async, hovering writes state, and a preview actor reacts by swapping meshes, poses, abilities and camera.',
  featured: true,
  readTime: '7 min read',
  tags: ['Unreal Engine 5', 'C++', 'UE MVVM', 'UI Architecture', 'Subsystems'],
  media: ['/assets/videos/ZeroLock/HeroSelectorScreen.mp4'],
  blocks: [
    { type: 'p', text: 'The hero select screen in **ZeroLock** shows a grid of heroes; hovering one shows them in 3D with their name, colour and four ability icons, and moving the mouse turns the camera around them. It\'s used in two places: on joining a match, and on an in-game swap pad.' },
    { type: 'p', text: 'The design is a one-way loop:' },
    { type: 'steps', items: [
      { title: 'A subsystem owns the state', text: '`UZL_CharacterSelectionSubsystem` (game instance) creates the view model and loads the hero list into it.' },
      { title: 'The UI writes intent', text: 'Hovering a tile sets `CurrentCharacter`; moving the mouse sets `LocalMousePos`. That\'s all the widget does.' },
      { title: 'An actor reacts', text: '`AZL_CharacterSelector_Actor` listens to the view model, swaps the preview mesh and pose, and writes the resolved name and ability icons back.' },
      { title: 'The UI updates through bindings', text: 'The name, colour and icon widgets are bound to the view model, so they refresh by themselves.' },
    ]},

    { type: 'h', text: 'The view model' },
    { type: 'code', language: 'cpp', caption: 'Public/CharacterSelector/ZL_CharacterSelectionVM.h (excerpt)', code:
`DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FOnCharacterChanged, UZL_Character_Data_Asset*, NewCharacter);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FOnCMousePosChanged, FVector2D, NewMousePos);

UCLASS()
class ZEROLOCK_API UZl_CharacterSelectionVM : public UMVVMViewModelBase
{
    GENERATED_BODY()

public:
    UPROPERTY(BlueprintReadWrite, FieldNotify, Setter, Getter, Category = "State")
    TObjectPtr<UZL_Character_Data_Asset> CurrentCharacter;

    UPROPERTY(BlueprintReadWrite, FieldNotify, Setter, Getter, Category = "State")
    TArray<TObjectPtr<UZL_Character_Data_Asset>> CharacterList;

    UPROPERTY(BlueprintReadWrite, FieldNotify, Setter, Getter, Category = "State")
    FVector2D LocalMousePos;

    // Written back by the preview actor, read by the UI bindings.
    UPROPERTY(BlueprintReadWrite, FieldNotify, Setter, Getter, Category = "State")
    FText CharacterName;

    UPROPERTY(BlueprintReadWrite, FieldNotify, Setter, Getter, Category = "State")
    FColor ColorSelected;

    UPROPERTY(BlueprintReadWrite, FieldNotify, Setter, Getter, Category = "State")
    UTexture2D* Ability1;   // ...Ability2, Ability3, Ability4

    // C++ listeners (the preview actor) use these; widgets use the FieldNotify bindings.
    UPROPERTY(BlueprintAssignable) FOnCharacterChanged OnCharacterChanged;
    UPROPERTY(BlueprintAssignable) FOnCMousePosChanged OnMousePosChanged;
};` },
    { type: 'code', language: 'cpp', caption: 'Private/CharacterSelector/ZL_CharacterSelectionVM.cpp', code:
`void UZl_CharacterSelectionVM::SetCurrentCharacter(UZL_Character_Data_Asset* InCharacter)
{
    // Fires only on a real change, so hovering the same tile twice does nothing.
    if (UE_MVVM_SET_PROPERTY_VALUE(CurrentCharacter, InCharacter))
    {
        OnCharacterChanged.Broadcast(InCharacter);
    }
}` },

    { type: 'h', text: 'Loading heroes in a subsystem' },
    { type: 'p', text: 'The subsystem lives on the game instance, so the state survives level changes and both the join screen and the swap pad share it. Hero data assets are soft references in the hero table and load asynchronously:' },
    { type: 'code', language: 'cpp', caption: 'CharacterSelector/ZL_CharacterSelectionSubsystem.cpp', code:
`void UZL_CharacterSelectionSubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
    Super::Initialize(Collection);
    SelectionVM = NewObject<UZl_CharacterSelectionVM>(this);

    if (UZero_BaseGameInstance* GI = Cast<UZero_BaseGameInstance>(GetGameInstance()))
    {
        if (GI->CharacterDataTable)
        {
            LoadCharacterTable(GI->CharacterDataTable);
        }
    }
}

void UZL_CharacterSelectionSubsystem::LoadCharacterTable(UDataTable* Table)
{
    InternalTable = Table;
    TArray<FSoftObjectPath> TargetsToLoad;
    Table->ForeachRow<FHeroTableRow>(TEXT("Loading"), [&](const FName&, const FHeroTableRow& Row)
    {
        TargetsToLoad.Add(Row.HeroAsset.ToSoftObjectPath());
    });

    UAssetManager::GetStreamableManager().RequestAsyncLoad(TargetsToLoad,
        FStreamableDelegate::CreateUObject(this, &UZL_CharacterSelectionSubsystem::OnAssetsLoaded, TargetsToLoad));
}

void UZL_CharacterSelectionSubsystem::OnAssetsLoaded(TArray<FSoftObjectPath> LoadedPaths)
{
    TArray<TObjectPtr<UZL_Character_Data_Asset>> Heroes;
    InternalTable->ForeachRow<FHeroTableRow>(TEXT("Populating"), [&](const FName&, const FHeroTableRow& Row)
    {
        if (Row.HeroAsset.IsValid()) Heroes.Add(Row.HeroAsset.Get());
    });
    SelectionVM->SetCharacterList(Heroes);   // the tile view is bound to this
}` },

    { type: 'h', text: 'The preview actor' },
    { type: 'p', text: 'A scene capture renders only the preview mesh into the widget. On `BeginPlay` the actor grabs the shared view model from the subsystem and subscribes. When the hero changes it applies that hero\'s mesh, pose and preview camera, then resolves the four ability icons straight from the hero class\'s default object, so ability icons never have to be duplicated into the hero data asset:' },
    { type: 'code', language: 'cpp', caption: 'CharacterSelector/ZL_CharacterSelector_Actor.cpp (simplified)', code:
`void AZL_CharacterSelector_Actor::BeginPlay()
{
    Super::BeginPlay();
    CaptureComp->ShowOnlyComponent(PreviewMesh);
    SetPreview(nullptr, nullptr);   // empty until a hero is hovered

    if (auto* Subsystem = GetGameInstance()->GetSubsystem<UZL_CharacterSelectionSubsystem>())
    {
        BoundVM = Subsystem->SelectionVM;
        BoundVM->OnCharacterChanged.AddDynamic(this, &ThisClass::OnViewModelFieldChanged);
        BoundVM->OnMousePosChanged.AddDynamic(this, &ThisClass::OnMousePosChanged);
        OnViewModelFieldChanged(BoundVM->CurrentCharacter);
    }
}

void AZL_CharacterSelector_Actor::OnViewModelFieldChanged(UZL_Character_Data_Asset* NewHero)
{
    if (!NewHero) { /* clear mesh, name and icons */ return; }

    SetPreview(NewHero->DisplaySeletalMesh, NewHero->DisplayAnimation, NewHero->DisplayAnimationPoseTime);
    ApplyPreviewSettings(NewHero->bOverridePreviewSettings ? NewHero->PreviewSettings : DefaultPreviewSettings,
                         FLinearColor(NewHero->IconColor));

    BoundVM->SetCharacterName(FText::FromString(NewHero->CharacterName));
    BoundVM->SetColorSelected(NewHero->IconColor);

    // Ability icons come from the hero class's default object.
    if (const AZeroLockCharacter* Hero = NewHero->CharacterClass->GetDefaultObject<AZeroLockCharacter>())
    {
        auto IconOf = [](TSubclassOf<UBaseGameplayAbility> Ability)
        {
            return Ability ? Ability->GetDefaultObject<UBaseGameplayAbility>()->IconImage : nullptr;
        };
        BoundVM->SetAbility1(IconOf(Hero->SecondryFireAbility));
        BoundVM->SetAbility2(IconOf(Hero->Ability_1));
        BoundVM->SetAbility3(IconOf(Hero->Ability_2));
        BoundVM->SetAbility4(IconOf(Hero->UltimateAbility));
    }
}` },

    { type: 'h', text: 'Mouse-driven camera' },
    { type: 'p', text: 'Mouse movement over the screen is written to the view model as a normalized position. The actor maps it to a target spring-arm yaw and eases toward it every tick, which gives the preview a light, physical feel without the UI ever touching a transform:' },
    { type: 'code', language: 'cpp', caption: 'ZL_CharacterSelector_Actor.cpp (simplified)', code:
`void AZL_CharacterSelector_Actor::OnMousePosChanged(FVector2D NewMousePos)
{
    const float MaxYaw = 20.f;
    const float AlphaX = FMath::Clamp(NewMousePos.X, -1.f, 1.f);
    TargetSpringArmRot = FRotator(BaseCameraPitch, BaseCameraYaw + AlphaX * MaxYaw, 0.f);
}

void AZL_CharacterSelector_Actor::Tick(float DeltaTime)
{
    Super::Tick(DeltaTime);
    const FRotator Current = SpringArm->GetRelativeRotation();
    SpringArm->SetRelativeRotation(
        UKismetMathLibrary::REase(Current, TargetSpringArmRot, 0.1f, true, EEasingFunc::CircularIn));
}` },

    { type: 'h', text: 'Why this approach works' },
    { type: 'list', items: [
      '**Clear ownership.** The view model owns the truth; the widget writes intent; the actor renders.',
      '**No widget-to-actor references.** The UI and the preview actor have never heard of each other.',
      '**Reusable.** The swap pad in the match reuses the same widget, subsystem and actor with one flag (`bSwapHeroOnClick`).',
      '**New heroes are data.** Add a row to the hero table with a data asset and the screen picks it up, icons included.',
    ]},
  ],
}
