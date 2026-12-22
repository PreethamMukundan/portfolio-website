// ZeroLock mechanic post. Block types: see src/components/ArticleBlocks.jsx

export default {
  id: 'mvvm-hud',
  title: 'An MVVM HUD Where Widgets Know Nothing About Gameplay',
  subtitle: 'UE5 MVVM view models fed by GAS, resolved by context, and bound in Blueprint without a single direct reference to the character.',
  description: 'A fully MVVM-driven HUD: health, ammo, stamina, souls, abilities and the team bar all bind to view models fed by GAS, so widgets never touch the character, ASC or controller.',
  featured: true,
  readTime: '9 min read',
  tags: ['Unreal Engine 5', 'C++', 'UE MVVM', 'CommonUI', 'GAS', 'UI Architecture'],
  media: ['/assets/videos/ZeroLock/MVVM.mp4'],
  blocks: [
    { type: 'p', text: 'The HUD in **ZeroLock** follows one strict rule: **widgets have zero knowledge of gameplay systems.** No widget holds a reference to the character, the Ability System Component or the controller. Widgets are disposable skins that bind to view models, and view models are the only thing that talks to gameplay.' },
    { type: 'p', text: 'That matters in a hero shooter because heroes get swapped mid-match, pawns respawn and replicate late, and the same health bar shows on your HUD and above other players\' heads. If the UI pulled data from the pawn directly, every one of those cases would be a bug.' },

    { type: 'h', text: 'Who owns which view model' },
    { type: 'table', headers: ['View model', 'Owner', 'Fed by'], rows: [
      ['UZL_VM_Attributes', 'The hero', 'GAS attribute change delegates: health, barrier, ammo, stamina, souls'],
      ['UZL_VM_AbilitiesContainer', 'UZL_AbilityUIManagerComponent', 'ASC ability added / upgraded events, cooldown tags'],
      ['UZL_VM_GameState', 'The game state', 'Teams and match timer'],
      ['UZL_VM_PlayerInfo', 'The game state, one per player', 'Player state (name, K/D/A, hero)'],
      ['UZl_CharacterSelectionVM', 'A game instance subsystem', 'The hero table (see Character Selector)'],
    ]},

    { type: 'h', text: 'A view model is just observable fields' },
    { type: 'p', text: 'Each field is a `FieldNotify` property with a setter. Derived values, such as health percentage or the "12 / 30" ammo text, are `FieldNotify` functions that the setter re-broadcasts, so no widget ever does math:' },
    { type: 'code', language: 'cpp', caption: 'Public/UI/MVVM/ZL_VM_Attributes.h (excerpt)', code:
`UCLASS()
class ZEROLOCK_API UZL_VM_Attributes : public UMVVMViewModelBase
{
    GENERATED_BODY()

public:
    float GetHealth() const { return Health; }
    void SetHealth(const float& InHealth);

    UFUNCTION(BlueprintPure, FieldNotify)
    const float GetHealthPercentage() const { return Health / MaxHealth; }

    /** Combat barrier as a fraction of max health, drawn over the health bar. */
    UFUNCTION(BlueprintPure, FieldNotify)
    const float GetBarrierPercentage() const { return MaxHealth > 0.f ? Barrier / MaxHealth : 0.f; }

    // Whole stamina points ready to spend (the pips that are full).
    UFUNCTION(BlueprintPure, FieldNotify)
    int32 GetStaminaCharges() const { return FMath::FloorToInt(Stamina + KINDA_SMALL_NUMBER); }

    // 0-1 fill of the stamina point that is currently regenerating.
    UFUNCTION(BlueprintPure, FieldNotify)
    float GetStaminaRechargeProgress() const;

    UFUNCTION(BlueprintPure, FieldNotify)
    FText GetSoulsText() const { return FText::AsNumber(Souls); }

private:
    UPROPERTY(BlueprintReadOnly, FieldNotify, Getter, Setter, meta=(AllowPrivateAccess=true))
    float Health;

    UPROPERTY(BlueprintReadOnly, FieldNotify, Getter, Setter, meta=(AllowPrivateAccess=true))
    float MaxHealth;

    UPROPERTY(BlueprintReadOnly, FieldNotify, Getter, Setter, meta=(AllowPrivateAccess=true))
    float Barrier = 0.f;

    UPROPERTY(BlueprintReadOnly, FieldNotify, Getter, Setter, meta=(AllowPrivateAccess=true))
    float Stamina;

    UPROPERTY(BlueprintReadOnly, FieldNotify, Getter, Setter, meta=(AllowPrivateAccess=true))
    int32 Souls = 0;
};` },
    { type: 'code', language: 'cpp', caption: 'Private/UI/MVVM/ZL_VM_Attributes.cpp', code:
`void UZL_VM_Attributes::SetHealth(const float& InHealth)
{
    // Only broadcasts when the value actually changed.
    if (UE_MVVM_SET_PROPERTY_VALUE(Health, InHealth))
    {
        UE_MVVM_BROADCAST_FIELD_VALUE_CHANGED(GetHealthPercentage);
    }
}` },

    { type: 'h', text: 'Feeding it from GAS' },
    { type: 'p', text: 'The hero creates its attribute view model once, seeds it from the attribute set, then pushes every change from the ASC\'s attribute delegates. This is the only place gameplay and UI meet:' },
    { type: 'code', language: 'cpp', caption: 'ZeroLockCharacter.cpp', code:
`void AZeroLockCharacter::CreateVM_Att()
{
    if (VM_Attributes) return;
    VM_Attributes = NewObject<UZL_VM_Attributes>(this);

    if (AttributeSet)
    {
        VM_Attributes->SetHealth(AttributeSet->GetCurrentHealth());
        VM_Attributes->SetMaxHealth(AttributeSet->GetMaximumHealth());
        VM_Attributes->SetAmmo(static_cast<int32>(AttributeSet->GetCurrentAmmo()));
        VM_Attributes->SetMaxAmmo(static_cast<int32>(AttributeSet->GetMaxAmmo()));
        VM_Attributes->SetStamina(AttributeSet->GetStamina());
        VM_Attributes->SetMaxStamina(AttributeSet->GetMaxStamina());
        VM_Attributes->SetSouls(static_cast<int32>(AttributeSet->GetSoul()));
    }
}

void AZeroLockCharacter::HealthAttributeChanged(const FOnAttributeChangeData& Data)
{
    if (!AttributeSet) return;
    // ...death and overhead bar handling...

    if (UZL_VM_Attributes* VM = GetVM_Attributes())
    {
        VM->SetHealth(AttributeSet->GetCurrentHealth());
        VM->SetMaxHealth(AttributeSet->GetMaximumHealth());
        VM->SetBarrier(AttributeSet->GetCombatBarrier());
    }
}` },

    { type: 'h', text: 'Two ways a widget gets its view model' },
    { type: 'p', text: '**Resolvers** let a widget find its view model from context, without knowing where it lives. The widget Blueprint just picks the resolver class in its Viewmodels panel:' },
    { type: 'code', language: 'cpp', caption: 'UI/MVVM/ZL_VMCR_Attributes.cpp', code:
`UObject* UZL_VMCR_Attributes::CreateInstance(const UClass* ExpectedType, const UUserWidget* UserWidget,
                                             const UMVVMView* View) const
{
    if (!UserWidget) return nullptr;

    // Whatever pawn owns this widget: the local hero on the HUD, after a respawn or a hero swap too.
    if (AZeroLockCharacter* Hero = Cast<AZeroLockCharacter>(UserWidget->GetOwningPlayerPawn()))
    {
        return Hero->GetVM_Attributes();
    }
    return nullptr;
}` },
    { type: 'table', headers: ['Resolver', 'Returns'], rows: [
      ['UZL_VMCR_Attributes', 'The owning pawn\'s attribute VM'],
      ['UZL_AbilitiesResolver', 'The ability bar container VM'],
      ['UZL_AbilitesTimerResolver', 'The ability timer / progression stack VM'],
      ['UZL_GameStateResolver', 'The game state VM (teams, timer)'],
    ]},
    { type: 'p', text: '**Manual injection** is for widgets created at runtime with a specific owner: team bar cards, overhead health bars, list entries, tooltips. The creator sets the view model by name:' },
    { type: 'code', language: 'cpp', caption: 'Manual view model injection', code:
`// The FName must match the view model name in the widget Blueprint.
if (UMVVMView* View = UMVVMSubsystem::GetViewFromUserWidget(this))
{
    View->SetViewModel(FName("ZL_VM_PlayerInfo"), PlayerInfoVM);
}` },

    { type: 'h', text: 'The ability bar' },
    { type: 'p', text: 'A component on the hero, `UZL_AbilityUIManagerComponent`, owns four ability-slot view models. When the ASC grants an ability, the component finds the slot by the input tag stored in the spec\'s dynamic source tags and fills in icon, name, descriptions, charges and cooldown tags:' },
    { type: 'code', language: 'cpp', caption: 'UI/MVVM/Abilities/ZL_AbilityUIManagerComponent.cpp · OnAbilityAdded (excerpt)', code:
`void UZL_AbilityUIManagerComponent::OnAbilityAdded(FGameplayAbilitySpec& Spec)
{
    UBaseGameplayAbility* Ability = Cast<UBaseGameplayAbility>(Spec.Ability);
    if (!Ability) return;

    // The slot comes from the input tag the hero granted the ability with.
    UZL_VM_AbilityIcon* TargetSlot = nullptr;
    for (const FGameplayTag& Tag : Spec.GetDynamicSpecSourceTags())
    {
        if (AbilityTagMap.Contains(Tag))
        {
            TargetSlot = AbilityTagMap[Tag];
            break;
        }
    }
    if (!TargetSlot) return;

    SlotToAbilityMap.Add(TargetSlot, Ability);
    TargetSlot->SetIconTexture(Ability->IconImage);
    TargetSlot->SetAbilityName(FText::FromString(Ability->AbilityName));
    TargetSlot->SetAbilityDescription(FText::FromString(Ability->AbilityDescription));

    // Charged abilities: show pips and follow the charge attribute.
    if (Ability->bIsChargedAbility)
    {
        const FGameplayAttribute ChargeAttr = GetChargeAttributeForSlot(Ability->Slot);
        FOnGameplayAttributeValueChange& ChargeDelegate = ASC->GetGameplayAttributeValueChangeDelegate(ChargeAttr);
        ChargeDelegate.RemoveAll(this);   // OnAbilityAdded can run again for the same spec
        ChargeDelegate.AddUObject(this, &ThisClass::OnChargeAttributeChanged, TargetSlot);
    }
    // ...cooldown tag and stack tag bindings...
}` },
    { type: 'p', text: 'Cooldowns are polled only while one is running: a 30 Hz timer reads the remaining time of the effects carrying each slot\'s cooldown tag, pushes a 0 to 1 value into the view model, and stops itself when nothing is cooling down. The round icon widget binds its radial sweep straight to that value.' },
    { type: 'code', language: 'cpp', caption: 'ZL_AbilityUIManagerComponent.cpp · RefreshCooldowns', code:
`void UZL_AbilityUIManagerComponent::RefreshCooldowns()
{
    UAbilitySystemComponent* ASC = Cast<AZeroLockCharacter>(GetOwner())->GetAbilitySystemComponent();
    bool bAnyActive = false;

    for (auto& Element : TagToSlotMap)
    {
        if (ASC->GetTagCount(Element.Key) > 0)
        {
            bAnyActive = true;
            const FGameplayEffectQuery Query =
                FGameplayEffectQuery::MakeQuery_MatchAnyOwningTags(FGameplayTagContainer(Element.Key));
            TArray<TPair<float, float>> Times = ASC->GetActiveEffectsTimeRemainingAndDuration(Query);
            if (Times.Num() > 0)
            {
                Element.Value->UpdateCooldown(Times[0].Key, Times[0].Value);
            }
        }
        else
        {
            Element.Value->UpdateCooldown(0.f, 0.f);
        }
    }

    if (!bAnyActive)
    {
        GetWorld()->GetTimerManager().ClearTimer(CooldownTimerHandle);
    }
}` },

    { type: 'h', text: 'What\'s on the HUD' },
    { type: 'list', items: [
      '**Health, barrier, ammo, stamina pips, souls**: all from `UZL_VM_Attributes`, shared by several widgets with no duplicated logic.',
      '**Ability bar**: four slot view models with cooldown sweeps, charge pips, stack counters and level pips.',
      '**Team bar**: one card per player, rebuilt when teams change, with live health, hero portrait and K/D/A.',
      '**Match timer**: bound to the game state view model\'s formatted time.',
    ]},

    { type: 'h', text: 'Why this works' },
    { type: 'list', items: [
      '**Widgets are stateless and disposable.** Rebuilding the HUD after a hero swap is just creating it again.',
      '**View models are reusable.** The health bar on your HUD and the one above an enemy bind to the same type.',
      '**Gameplay evolves without touching UI.** Adding barrier meant one field and one setter call; no widget code changed.',
      '**Multiplayer-safe.** Everything flows from replicated attributes and state, never from client guesses.',
    ]},
  ],
}
