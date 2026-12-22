// ZeroLock mechanic post. Block types: see src/components/ArticleBlocks.jsx

export default {
  id: 'itemshop-ui',
  title: 'Item Shop UI: A Data-Driven, Server-Authoritative Shop',
  subtitle: 'CommonUI widgets that build themselves from a DataTable, and icons that only change when the server says so.',
  description: 'A data-driven item shop in CommonUI: async-loaded from a DataTable, routed into category and tier tile views, with icon states driven entirely by the replicated inventory.',
  featured: true,
  readTime: '8 min read',
  tags: ['Unreal Engine 5', 'C++', 'CommonUI', 'UI Architecture', 'Multiplayer'],
  media: ['/assets/videos/ZeroLock/ItemShopUI.mp4'],
  blocks: [
    { type: 'p', text: 'The shop in **ZeroLock** works like a MOBA shop: three categories (Weapon, Spirit, Vitality), four tiers each, items that upgrade into other items, active items with their own keys, and imbue items that attach to one of your abilities. The UI has to show all of that clearly, and it can never lie about what you own in a networked game.' },
    { type: 'p', text: 'The two rules I built it around:' },
    { type: 'list', items: [
      '**The UI is built from data.** Nothing about an item is hand-placed in a widget. Add a row to the item table and it appears in the right category and tier.',
      '**The server owns the truth.** A click only sends a request. Icons change when the replicated inventory changes, so a refused purchase never shows as owned.',
    ]},

    { type: 'h', text: 'Widget structure' },
    { type: 'table', headers: ['Widget', 'Job'], rows: [
      ['UZL_ItemShop_Base', 'The controller: loads items, routes them to categories, handles clicks, listens to the inventory'],
      ['UZL_ItemShopCategory', 'One per category: four `UCommonTileView`s, one per tier'],
      ['UZL_ITemIcon', 'The tile entry: icon, cost, state (default, owned, upgradeable, blocked), tooltip'],
      ['UZL_ItemTooltipWidget', 'Stats and description on hover'],
      ['UZL_ImbuePicker', 'Pops up when an imbue item needs an ability chosen'],
      ['UZL_Hero_HUD_Inventory', 'The HUD side: shows what you own'],
    ]},
    { type: 'p', text: 'Category switching is a `CommonActivatableWidgetSwitcher`, so changing tabs never rebuilds widgets. The shop sits on its own CommonUI layer (`UI.Layer.Itemshop`) above the game HUD.' },

    { type: 'h', text: 'Loading items asynchronously' },
    { type: 'p', text: 'The item table holds soft references to the item data assets, so opening the shop doesn\'t hitch the game. The base widget collects every unloaded path and asks the `StreamableManager` for all of them at once:' },
    { type: 'code', language: 'cpp', caption: 'UI/ItemShop/ZL_ItemShop_Base.cpp · LoadItemsAsync', code:
`void UZL_ItemShop_Base::LoadItemsAsync()
{
    if (!ItemTable) return;

    TArray<FItemTableRow*> Rows;
    ItemTable->GetAllRows(TEXT("LoadingItems"), Rows);

    TArray<FSoftObjectPath> Paths;
    for (FItemTableRow* Row : Rows)
    {
        if (Row && Row->ItemAsset.IsValid())
        {
            LoadedItems.AddUnique(Row->ItemAsset.Get());       // already in memory
        }
        else if (Row && !Row->ItemAsset.IsNull())
        {
            Paths.Add(Row->ItemAsset.ToSoftObjectPath());      // needs loading
        }
    }

    if (Paths.Num() == 0)
    {
        OnItemsLoaded();
        return;
    }

    FStreamableManager& Streamable = UAssetManager::GetStreamableManager();
    Streamable.RequestAsyncLoad(Paths,
        FStreamableDelegate::CreateUObject(this, &UZL_ItemShop_Base::OnItemsLoaded));
}` },

    { type: 'h', text: 'Routing items to category and tier' },
    { type: 'p', text: 'Once loaded, each item is routed by its type, then by its tier inside the category widget. The "All" view gets the full list. Tier 5 items share the Tier 4 row so the grid stays four rows tall:' },
    { type: 'code', language: 'cpp', caption: 'ZL_ItemShop_Base.cpp / ZL_ItemShopCategory.cpp (simplified)', code:
`void UZL_ItemShop_Base::AddtoCategory(UZero_Item_data* Item)
{
    switch (Item->ItemType)
    {
    case EZeroLockItemType::Spirit:   SpiritCategory->AddItemToTier(Item);   break;
    case EZeroLockItemType::Vitality: VitalityCategory->AddItemToTier(Item); break;
    default:                          WeaponCategory->AddItemToTier(Item);   break;
    }
}

void UZL_ItemShopCategory::AddItemToTier(UZero_Item_data* Item)
{
    switch (Item->ItemTierType)
    {
    case EZeroLockItemTier::Tier1: addtoLists(Item, Tier1_Items, Tier1_ItemListView); break;
    case EZeroLockItemTier::Tier2: addtoLists(Item, Tier2_Items, Tier2_ItemListView); break;
    case EZeroLockItemTier::Tier3: addtoLists(Item, Tier3_Items, Tier3_ItemListView); break;
    case EZeroLockItemTier::Tier4:
    case EZeroLockItemTier::Tier5: addtoLists(Item, Tier4_Items, Tier4_ItemListView); break;
    default:                       addtoLists(Item, Tier1_Items, Tier1_ItemListView); break;
    }
}` },

    { type: 'h', text: 'One click path, decided by inventory state' },
    { type: 'p', text: 'Every tile calls the same `ItemPressed`. What it does depends on what the inventory says right now: sell if owned, ignore if it\'s been upgraded into something else, open the imbue picker if the item needs an ability, otherwise buy. All of them are server RPCs on the inventory component:' },
    { type: 'code', language: 'cpp', caption: 'ZL_ItemShop_Base.cpp · ItemPressed', code:
`void UZL_ItemShop_Base::ItemPressed(UZero_Item_data* ItemData)
{
    UZero_Item_Inventory_Component* Inventory = GetHeroInventory();
    if (!Inventory || !ItemData) return;

    // Icons change when the server's answer replicates, so a refused purchase never shows as owned.
    if (Inventory->HasItem(ItemData))
    {
        Inventory->ServerSellItem(ItemData);
    }
    else if (Inventory->IsUpgradedAway(ItemData))
    {
        return;
    }
    else if (Inventory->NeedsImbueChoice(ItemData))
    {
        if (!ImbuePicker)
        {
            ImbuePicker = CreateWidget<UZL_ImbuePicker>(this, UZL_ImbuePicker::StaticClass());
        }
        ImbuePicker->AddToViewport(1000);
        ImbuePicker->Open(ItemData, Inventory);
    }
    else
    {
        Inventory->ServerBuyItem(ItemData, nullptr);
    }
}` },
    { type: 'p', text: '`GetHeroInventory()` looks the pawn up on every call instead of caching it, because swapping heroes mid-match gives you a new pawn while the shop widget lives on.' },

    { type: 'h', text: 'Icon state comes from replication, not clicks' },
    { type: 'p', text: 'Each tile has four states: **Default**, **Sold** (owned), **ReadyToUpgrade** (you own a component of it, so it\'s discounted) and **Blocked** (you already upgraded past it). They\'re computed in one place, from the replicated inventory, whenever the inventory\'s `ItemDelegate` fires:' },
    { type: 'code', language: 'cpp', caption: 'UI/ItemShop/ZL_ITemIcon.cpp · RefreshState', code:
`void UZL_ITemIcon::RefreshState(const UZero_Item_Inventory_Component* Inventory)
{
    if (!Inventory || !ItemDataToStore) return;

    const TArray<UZero_Item_data*> Components = Inventory->GetOwnedComponents(ItemDataToStore);
    UZero_Item_data* UpgradeFrom = Components.IsEmpty() ? nullptr : Components[0];

    EItemState NewState = EItemState::Default;
    if (Inventory->HasItem(ItemDataToStore))              NewState = EItemState::Sold;
    else if (Inventory->IsUpgradedAway(ItemDataToStore))  NewState = EItemState::Blocked;
    else if (UpgradeFrom)                                 NewState = EItemState::ReadyToUpgrade;

    if (NewState == ItemCurrentState && UpgradeFrom == ItemUpgradedFrom) return;

    // Reset the visuals, then apply the new state.
    if (ItemCurrentState == EItemState::ReadyToUpgrade) SetItemCanBeUpgradedTo(false, nullptr);
    SetOnItemSold();

    if (NewState == EItemState::Sold)                    SetOnItemPurchased();
    else if (NewState == EItemState::Blocked)            SetUpgradedBlocked();
    else if (NewState == EItemState::ReadyToUpgrade)     SetItemCanBeUpgradedTo(true, UpgradeFrom);
}` },
    { type: 'callout', title: 'Why not update on click?', text: 'An early version flipped the icon to "owned" the moment you clicked. With latency, or when the server refused (not enough souls, no free slot), the shop showed items you didn\'t have. Driving everything from `OnRep` fixed that class of bug completely.' },

    { type: 'h', text: 'The server side of a purchase' },
    { type: 'p', text: 'The inventory component does the real work: it refuses duplicates, works out upgrades (owned components are consumed and credited at full cost), keeps an upgraded active item on the same key and cooldown, checks souls, then applies the item\'s effects:' },
    { type: 'code', language: 'cpp', caption: 'Items/Zero_Item_Inventory_Component.cpp · ServerBuyItem (abridged)', code:
`void UZero_Item_Inventory_Component::ServerBuyItem_Implementation(UZero_Item_data* ItemData, UZero_Item_data*)
{
    if (!ItemData || HasItem(ItemData) || IsUpgradedAway(ItemData)) return;

    const TArray<UZero_Item_data*> Components = GetOwnedComponents(ItemData);
    if (Components.IsEmpty() && !HasSlotToBuy()) return;

    // Owned components are credited at full cost.
    int32 Price = ItemData->Cost;
    for (const UZero_Item_data* Component : Components)
    {
        Price -= Component->Cost;
    }
    Price = FMath::Max(Price, 0);
    if (!HasEnoughSouls(Price)) return;

    // An upgrade takes over the slot of what it replaces.
    int32 Slot = Items.Num();
    for (UZero_Item_data* Component : Components)
    {
        const int32 Index = FindItemIndex(Component);
        RemoveItemEffects(Items[Index]);
        Items.RemoveAt(Index);
        Slot = FMath::Min(Slot, Index);
    }

    FZeroInventoryItem NewItem;
    NewItem.ItemData = ItemData;
    Items.Insert(NewItem, Slot);

    ChangeSouls(-Price);
    ApplyItemEffects(Items[Slot]);
    ItemDelegate.Broadcast(Items);
}` },

    { type: 'h', text: 'What I took away' },
    { type: 'list', items: [
      '**Async-load from soft references.** Shops are big; opening one should never hitch the game.',
      '**One click path.** Buy, sell, upgrade and imbue all start in `ItemPressed`, and every one is a server request.',
      '**State from replication only.** The client never guesses. The icon reflects the replicated inventory, nothing else.',
      '**Keep layout data-driven.** Category and tier come from the item asset, so new items need zero UI work.',
    ]},
  ],
}
