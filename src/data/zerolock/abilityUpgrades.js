// ZeroLock mechanic post. Block types: see src/components/ArticleBlocks.jsx

export default {
  id: 'ability-upgrade-stacking',
  title: 'Ability Upgrades and Stacking Without Re-Granting',
  subtitle: 'Leveling a granted GAS ability in place, curve-table scaling, and tag-driven stacks that the HUD discovers by itself.',
  description: 'Abilities level up by mutating the granted spec (no remove and re-grant), values scale per level through curve tables, and stacking is driven by gameplay tags the HUD picks up automatically.',
  featured: true,
  readTime: '7 min read',
  tags: ['Unreal Engine 5', 'C++', 'GAS', 'UE MVVM', 'Multiplayer'],
  media: ['/assets/videos/ZeroLock/AbilityUpgradeAndStacking.mp4'],
  blocks: [
    { type: 'p', text: 'In **ZeroLock** each hero ability has four levels: 0 (unlocked) and three upgrades bought with ability points mid-match. Some abilities also **stack**: they build up a counter, for example on kills. Both have to feel instant, survive network latency, and show up on the HUD without per-ability UI code.' },

    { type: 'h', text: 'Level 0 means "not upgraded yet"' },
    { type: 'p', text: 'Abilities in the four slots are granted at **level 0**, with the slot\'s input tag stored in the spec\'s dynamic source tags. That tag is how the HUD finds the right slot, and how cooldowns are matched later:' },
    { type: 'code', language: 'cpp', caption: 'ZeroLockCharacter.cpp · GrantAbilityOfClassX', code:
`void AZeroLockCharacter::GrantAbilityOfClassX(TSubclassOf<UBaseGameplayAbility> AbilityToGrant,
                                              EGASAbilityInputID InputToBindTo, bool bBroadcast)
{
    if (!AbilityToGrant) return;

    // Level 0 = not upgraded yet.
    FGameplayAbilitySpec Spec(AbilityToGrant, 0, static_cast<int32>(InputToBindTo), this);

    // The slot's input tag rides on the spec: the HUD finds its slot by it.
    if (inputTags.Contains(InputToBindTo))
    {
        Spec.GetDynamicSpecSourceTags().AddTag(inputTags.FindRef(InputToBindTo));
    }

    // Passives have no key.
    if (AbilityToGrant.GetDefaultObject()->TargetStyle == EGASTargetConfirmationStyle::Passive)
    {
        Spec.InputID = static_cast<int32>(EGASAbilityInputID::None);
    }
    DefaultAbilitiesHandles.Add(AbilitySystemComp->GiveAbility(Spec));
}` },

    { type: 'h', text: 'Upgrading mutates the existing spec' },
    { type: 'p', text: 'The most important decision: an upgrade **never removes and re-grants** the ability. Re-granting would cancel an ability mid-cast, reset its cooldown and create a new prediction key. Instead, the server raises the level on the existing spec and marks it dirty so it replicates:' },
    { type: 'code', language: 'cpp', caption: 'UI/MVVM/Abilities/ZL_AbilityUIManagerComponent.cpp', code:
`// Client: the player clicked an ability icon on the HUD.
void UZL_AbilityUIManagerComponent::AbilityUpgradeCallBackFromUI(UZL_VM_AbilityIcon* AbilityIconVM, int32 NewLevel)
{
    if (NewLevel > 3) return;
    if (UGameplayAbility* Ability = *SlotToAbilityMap.Find(AbilityIconVM))
    {
        Server_UpgradeAbility(Ability->GetClass(), NewLevel);
        AbilityIconVM->SetAbilityLevel(NewLevel);
    }
}

// Server: raise the level on the granted spec, in place.
void UZL_AbilityUIManagerComponent::Server_UpgradeAbility_Implementation(
    TSubclassOf<UBaseGameplayAbility> AbilityClass, int32 NewLevel)
{
    UAbilitySystemComponent* ASC = Cast<AZeroLockCharacter>(GetOwner())->GetAbilitySystemComponent();
    if (FGameplayAbilitySpec* Spec = ASC->FindAbilitySpecFromClass(AbilityClass))
    {
        if (Spec->Level < NewLevel)
        {
            Spec->Level = NewLevel;
            ASC->MarkAbilitySpecDirty(*Spec);   // replicates; cooldowns and active effects stay intact
        }
    }
}` },

    { type: 'h', text: 'Values read the level live' },
    { type: 'p', text: 'Every tunable number on an ability is an `FScalableFloat` that points at a curve table row with four keys (levels 0 to 3). Because the ability reads `GetValueAtLevel(GetAbilityLevel())` every time it needs a value, the upgrade applies on the very next use, with no refresh step. Cooldowns work the same way and also fold in cooldown reduction from items:' },
    { type: 'code', language: 'cpp', caption: 'GAS/BaseGameplayAbility.cpp · GetCoolDownTime', code:
`float UBaseGameplayAbility::GetCoolDownTime() const
{
    if (!GetCurrentActorInfo()) return 0.f;

    // CooldownDuration is an FScalableFloat: Value x curve row, evaluated at the current level.
    const float CooldownTime = CooldownDuration.GetValueAtLevel(GetAbilityLevel());

    const AZeroLockCharacter* Hero = Cast<AZeroLockCharacter>(GetAvatarActorFromActorInfo());
    if (!Hero || !Hero->GetMyAttributeSet()) return CooldownTime;

    // Item cooldown reduction, plus any imbue item attached to this ability.
    const float CDR = Hero->GetMyAttributeSet()->GetCooldownReduction()
                    + GetImbueBonus(EZL_ItemStat::CooldownReduction);
    return CooldownTime * (1.f - CDR / 100.f);
}` },
    { type: 'table', headers: ['Curve row', 'L0', 'L1', 'L2', 'L3'], rows: [
      ['Barrage_Damage', '40', '40', '55', '70'],
    ]},

    { type: 'h', text: 'Stacking through gameplay tags' },
    { type: 'p', text: 'Stacking is generic: the stacks live on a **stacking gameplay effect**, and the ability names that effect\'s asset tag as its `StackTag`. The effect\'s stack count *is* the ability\'s stack count, so stacking rules (limits, duration, what happens on expiry) are all configured on the effect, with no ability-specific code. The ability base class only declares it:' },
    { type: 'code', language: 'cpp', caption: 'Public/GAS/BaseGameplayAbility.h (excerpt)', code:
`UPROPERTY(BlueprintReadOnly, EditAnywhere, Category = "Cooldown")
FGameplayTagContainer CooldownTags;

UPROPERTY(BlueprintReadOnly, EditAnywhere, Category = "Cooldown")
FScalableFloat CooldownDuration;          // per level, from the hero's curve table

UPROPERTY(BlueprintReadOnly, EditAnywhere, Category = "Stacks")
FGameplayTag StackTag;                    // asset tag of the stacking effect that holds this ability's stacks` },
    { type: 'p', text: 'When the HUD sets up a slot, it checks for a stack tag. If there is one, the slot is flagged as stacking (so the counter renders) and remembered by tag. Abilities without one never show a counter:' },
    { type: 'code', language: 'cpp', caption: 'ZL_AbilityUIManagerComponent.cpp · in OnAbilityAdded', code:
`const FGameplayTag StackTag = Ability->StackTag;
if (StackTag.IsValid())
{
    TargetSlot->SetbHasStacks(true);          // the stack counter widget becomes visible
    StackTagToSlotMap.Add(StackTag, TargetSlot);
}` },
    { type: 'p', text: 'The component also listens to every effect applied to the hero. When one carries a known stack tag, it ties that active effect to the slot and follows the effect\'s own stack-change delegate from then on:' },
    { type: 'code', language: 'cpp', caption: 'ZL_AbilityUIManagerComponent.cpp · OnGEApplied / OnStackChanged', code:
`// Bound to the ASC's OnActiveGameplayEffectAddedDelegateToSelf.
void UZL_AbilityUIManagerComponent::OnGEApplied(UAbilitySystemComponent* ASC, const FGameplayEffectSpec& SpecApplied,
                                                FActiveGameplayEffectHandle ActiveHandle)
{
    FGameplayTagContainer AssetTags;
    SpecApplied.GetAllAssetTags(AssetTags);

    for (const FGameplayTag& Tag : AssetTags)
    {
        if (StackTagToSlotMap.Contains(Tag))
        {
            UZL_VM_AbilityIcon* TargetSlot = StackTagToSlotMap[Tag];
            ActiveHandleToSlotMap.Add(ActiveHandle, TargetSlot);

            ASC->OnGameplayEffectStackChangeDelegate(ActiveHandle)->AddUObject(this, &ThisClass::OnStackChanged);
            TargetSlot->SetStackNum(SpecApplied.GetStackCount());
            break;
        }
    }
}

void UZL_AbilityUIManagerComponent::OnStackChanged(FActiveGameplayEffectHandle Handle, int32 NewCount, int32 OldCount)
{
    if (ActiveHandleToSlotMap.Contains(Handle))
    {
        ActiveHandleToSlotMap[Handle]->SetStackNum(NewCount);
    }
}` },
    { type: 'p', text: 'Upgrade confirmations from the server come back through the ASC\'s `OnAbilityUpgraded` delegate, which updates the slot\'s level pips the same way.' },

    { type: 'h', text: 'Charges, a close relative' },
    { type: 'p', text: 'Charged abilities (several uses, each recharging on its own timer) use the same pattern: the charge count is an attribute per slot, the recharge is a cooldown effect with a slot-specific tag, and the HUD follows both. Charges come back one at a time, and the recharge length is read fresh for each charge, so an upgrade or a new cooldown item applies to the very next charge. See the Gameplay Ability System post for the code.' },

    { type: 'h', text: 'The result' },
    { type: 'list', items: [
      '**Upgrades are instant and safe.** Active cooldowns, running effects and prediction state survive a level-up.',
      '**Numbers live in data.** Designers edit curve tables; abilities read them at the current level.',
      '**Stacks need no UI code.** Give the stacking effect an asset tag, set it as the ability\'s `StackTag`, and the counter appears.',
      '**A new multi-level ability takes minutes,** because state propagation and HUD feedback are handled by the framework.',
    ]},
  ],
}
