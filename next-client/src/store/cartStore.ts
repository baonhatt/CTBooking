'use client';

import { useState, useEffect } from 'react';

export interface CartItem {
  id: string; // Unique cart item ID (e.g. `movie_${packageId}` or `vr_${packageId}`)
  packageId: number;
  type: 'movie' | 'vr';
  name: string;
  price: number;
  quantity: number;
  selected: boolean;
  cover_image?: string;
  duration_min?: number;
  vr_genre?: string;
  movies?: any[];
  features?: string[];
  branchId?: number;
}

/** One cart per branch: the items of branch N are kept under `cinesphere_cart_items_<N>` in localStorage. A package's
 * movies and availability belong to a branch, so switching branch switches to that branch's cart; switching back
 * brings the earlier cart back. */
const STORAGE_PREFIX = 'cinesphere_cart_items_';
/** The single cart used before 08/12/2026, split once into the per-branch carts (see `splitLegacyCart`) */
const LEGACY_STORAGE_KEY = 'cinesphere_cart_items';
/** The branch the customer picked (written by useBranch), for items saved without one */
const SELECTED_BRANCH_KEY = 'selected_branch_id';
/** The most of one package in a cart */
const MAX_QUANTITY = 20;

const LISTENERS = new Set<() => void>();
const DRAWER_LISTENERS = new Set<(isOpen: boolean) => void>();

const memoryItemsCache = new Map<number, CartItem[]>();
let isCartDrawerOpen = false;

function storageKey(branchId: number) {
  return `${STORAGE_PREFIX}${branchId}`;
}

function notifyListeners() {
  LISTENERS.forEach((listener) => {
    try {
      listener();
    } catch (e) {
      console.error('Error in cart listener', e);
    }
  });
}

function notifyDrawerListeners(isOpen: boolean) {
  DRAWER_LISTENERS.forEach((listener) => {
    try {
      listener(isOpen);
    } catch (e) {
      console.error('Error in drawer listener', e);
    }
  });
}

function readStoredArray(key: string): CartItem[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function pickedBranchId(): number {
  if (typeof window === 'undefined') return 0;
  return Number(localStorage.getItem(SELECTED_BRANCH_KEY)) || 0;
}

// The old single cart: each item goes to the cart of the branch it was added at (the picked branch when it has
// none), after what that cart already holds, then the old key is removed. Runs once per browser.
function splitLegacyCart() {
  if (typeof window === 'undefined' || localStorage.getItem(LEGACY_STORAGE_KEY) === null) return;
  const itemsByBranch = new Map<number, CartItem[]>();
  readStoredArray(LEGACY_STORAGE_KEY).forEach((legacyItem) => {
    const branchId = Number(legacyItem.branchId) || pickedBranchId();
    if (!branchId) return;
    const branchItems = itemsByBranch.get(branchId) ?? readStoredArray(storageKey(branchId));
    if (!branchItems.some((branchItem) => branchItem.id === legacyItem.id)) {
      branchItems.push({ ...legacyItem, branchId });
    }
    itemsByBranch.set(branchId, branchItems);
  });
  try {
    itemsByBranch.forEach((branchItems, branchId) => {
      localStorage.setItem(storageKey(branchId), JSON.stringify(branchItems));
    });
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch (e) {
    console.error('Error splitting the old cart', e);
  }
}

function getStoredItems(branchId: number | null | undefined): CartItem[] {
  if (!branchId || typeof window === 'undefined') return [];
  const cached = memoryItemsCache.get(branchId);
  if (cached) return cached;
  splitLegacyCart();
  const items = readStoredArray(storageKey(branchId));
  memoryItemsCache.set(branchId, items);
  return items;
}

function saveStoredItems(branchId: number, items: CartItem[]) {
  if (!branchId) return;
  memoryItemsCache.set(branchId, items);
  if (typeof window === 'undefined') return;
  try {
    if (items.length > 0) {
      localStorage.setItem(storageKey(branchId), JSON.stringify(items));
    } else {
      localStorage.removeItem(storageKey(branchId));
    }
    window.dispatchEvent(new Event('cinesphere-cart-updated'));
    notifyListeners();
  } catch (e) {
    console.error('Error saving cart to localStorage', e);
  }
}

// The carts of the other branches that still hold something, for the "Còn N gói ở …" line of the drawer
function otherBranchCarts(branchId: number | null | undefined): Array<{ branchId: number; count: number }> {
  if (typeof window === 'undefined') return [];
  splitLegacyCart();
  const carts: Array<{ branchId: number; count: number }> = [];
  for (let keyIndex = 0; keyIndex < localStorage.length; keyIndex++) {
    const key = localStorage.key(keyIndex) || '';
    if (!key.startsWith(STORAGE_PREFIX)) continue;
    const otherBranchId = Number(key.slice(STORAGE_PREFIX.length));
    if (!otherBranchId || otherBranchId === Number(branchId)) continue;
    const count = getStoredItems(otherBranchId).length;
    if (count > 0) carts.push({ branchId: otherBranchId, count });
  }
  return carts;
}

export const cartStore = {
  getItems(branchId: number | null | undefined): CartItem[] {
    return getStoredItems(branchId);
  },

  getIsOpen(): boolean {
    return isCartDrawerOpen;
  },

  openCart() {
    isCartDrawerOpen = true;
    notifyDrawerListeners(true);
  },

  closeCart() {
    isCartDrawerOpen = false;
    notifyDrawerListeners(false);
  },

  toggleCart() {
    isCartDrawerOpen = !isCartDrawerOpen;
    notifyDrawerListeners(isCartDrawerOpen);
  },

  /** Adds to the cart of the item's branch (the picked branch when the item has none) */
  addItem(item: Omit<CartItem, 'id' | 'selected'> & { selected?: boolean }) {
    const branchId = Number(item.branchId) || pickedBranchId();
    if (!branchId) return [];
    const items = getStoredItems(branchId);
    const id = `${item.type}_${item.packageId}`;
    const existingIndex = items.findIndex((i) => i.id === id);

    let updated: CartItem[];
    if (existingIndex >= 0) {
      updated = items.map((i, idx) =>
        idx === existingIndex
          ? {
              ...i,
              quantity: Math.min(MAX_QUANTITY, i.quantity + (item.quantity || 1)),
              selected: true, // auto select when added/updated
              price: item.price ?? i.price,
              name: item.name ?? i.name,
              cover_image: item.cover_image ?? i.cover_image,
              movies: item.movies ?? i.movies,
              branchId
            }
          : i
      );
    } else {
      updated = [
        ...items,
        {
          ...item,
          id,
          branchId,
          quantity: item.quantity || 1,
          selected: item.selected ?? true
        }
      ];
    }

    saveStoredItems(branchId, updated);
    return updated;
  },

  updateQuantity(branchId: number, id: string, quantity: number) {
    const items = getStoredItems(branchId);
    let updated: CartItem[];
    if (quantity <= 0) {
      updated = items.filter((i) => i.id !== id);
    } else {
      updated = items.map((i) =>
        i.id === id ? { ...i, quantity: Math.min(MAX_QUANTITY, Math.max(1, quantity)) } : i
      );
    }
    saveStoredItems(branchId, updated);
    return updated;
  },

  removeItem(branchId: number, id: string) {
    const updated = getStoredItems(branchId).filter((i) => i.id !== id);
    saveStoredItems(branchId, updated);
    return updated;
  },

  toggleSelect(branchId: number, id: string) {
    const updated = getStoredItems(branchId).map((i) => (i.id === id ? { ...i, selected: !i.selected } : i));
    saveStoredItems(branchId, updated);
    return updated;
  },

  selectAll(branchId: number, selected: boolean) {
    const updated = getStoredItems(branchId).map((i) => ({ ...i, selected }));
    saveStoredItems(branchId, updated);
    return updated;
  },

  getSelectedItems(branchId: number): CartItem[] {
    return getStoredItems(branchId).filter((i) => i.selected);
  },

  clearSelected(branchId: number) {
    const updated = getStoredItems(branchId).filter((i) => !i.selected);
    saveStoredItems(branchId, updated);
    return updated;
  },

  /** Empties this branch's cart only */
  clearAll(branchId: number) {
    saveStoredItems(branchId, []);
  },

  otherBranchCarts,

  subscribe(listener: () => void) {
    LISTENERS.add(listener);
    if (typeof window !== 'undefined') {
      // Another tab changed a cart: drop the copies kept in memory
      const handleStorage = (e: StorageEvent) => {
        if (e.key === null || e.key.startsWith(STORAGE_PREFIX) || e.key === LEGACY_STORAGE_KEY) {
          memoryItemsCache.clear();
          listener();
        }
      };
      const handleCustom = () => {
        listener();
      };
      window.addEventListener('storage', handleStorage);
      window.addEventListener('cinesphere-cart-updated', handleCustom);

      return () => {
        LISTENERS.delete(listener);
        window.removeEventListener('storage', handleStorage);
        window.removeEventListener('cinesphere-cart-updated', handleCustom);
      };
    }
    return () => {
      LISTENERS.delete(listener);
    };
  },

  subscribeDrawer(listener: (isOpen: boolean) => void) {
    DRAWER_LISTENERS.add(listener);
    return () => {
      DRAWER_LISTENERS.delete(listener);
    };
  }
};

/** The cart of one branch (pass the selected branch): its items, totals and actions, plus how many items the other
 * branches' carts hold. With no branch yet the cart is empty. Components that only need `isOpen` may omit it. */
export function useCart(branchId?: number | null) {
  const activeBranchId = branchId ? Number(branchId) : 0;
  const [items, setItems] = useState<CartItem[]>([]);
  const [otherCarts, setOtherCarts] = useState<Array<{ branchId: number; count: number }>>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
    const readCarts = () => {
      setItems(cartStore.getItems(activeBranchId));
      setOtherCarts(cartStore.otherBranchCarts(activeBranchId));
    };
    readCarts();
    setIsOpen(cartStore.getIsOpen());

    const unsubscribeItems = cartStore.subscribe(readCarts);
    const unsubscribeDrawer = cartStore.subscribeDrawer((open) => {
      setIsOpen(open);
    });

    return () => {
      unsubscribeItems();
      unsubscribeDrawer();
    };
  }, [activeBranchId]);

  const totalItemsCount = items.length;
  const selectedItems = items.filter((item) => item.selected);
  const selectedCount = selectedItems.length;
  const selectedSubtotal = selectedItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const isAllSelected = items.length > 0 && items.every((item) => item.selected);

  const movieItems = selectedItems.filter((item) => item.type === 'movie');
  const vrItems = selectedItems.filter((item) => item.type === 'vr');
  const movieSubtotal = movieItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const vrSubtotal = vrItems.reduce((sum, item) => sum + item.price * item.quantity, 0);

  return {
    items,
    otherCarts,
    isOpen,
    isMounted,
    totalItemsCount,
    selectedItems,
    selectedCount,
    selectedSubtotal,
    isAllSelected,
    movieItems,
    vrItems,
    movieSubtotal,
    vrSubtotal,
    openCart: cartStore.openCart,
    closeCart: cartStore.closeCart,
    toggleCart: cartStore.toggleCart,
    addItem: cartStore.addItem,
    updateQuantity: (id: string, quantity: number) => cartStore.updateQuantity(activeBranchId, id, quantity),
    removeItem: (id: string) => cartStore.removeItem(activeBranchId, id),
    toggleSelect: (id: string) => cartStore.toggleSelect(activeBranchId, id),
    selectAll: (selected: boolean) => cartStore.selectAll(activeBranchId, selected),
    clearSelected: () => cartStore.clearSelected(activeBranchId),
    clearAll: () => cartStore.clearAll(activeBranchId)
  };
}
