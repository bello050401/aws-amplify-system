import type {MonthlyGoalsPorts} from './MonthlySalesGoals';
import {DocumentEntry} from './DocumentEntry';
import {PurchaseEntry} from './PurchaseEntry';
import {MarkdownScreen} from './MarkdownScreen';
import {MarkdownController,type MarkdownPorts} from '../domain/markdown';
import {WholesaleScreen} from './WholesaleScreen';
import {WholesaleController,type WholesalePorts} from '../domain/wholesale';
import { ProcurementEntry, procurementAvailable } from './ProcurementEntry';
import {PartnerCatalogScreen} from './PartnerCatalogScreen';
import {type CatalogSelectionPorts} from '../../../lib/inventory/partnerCatalogSelection';
import {buildSearchFieldDefs} from '../../../lib/inventory/advancedSearch';
import {MAX_EDIT_SELECTION,type SelectionRequest,type SelectionAction} from '../../../lib/inventory/selectionRequest';
import {MultiChoiceSheet} from './MultiChoiceSheet';
import {quickCategoryValues,validCategoryChoices,withFilterCategories,type CategoryChoice} from '../domain/categoryFilter';
import {InventoryQueryInput} from './InventoryQueryInput';
import type {ListPreferences} from '../domain/listPreferences';
import {splitCategoryNames} from '../../../lib/inventory/categories';
import {detailTiming} from '../runtime/detailTiming';
import {newInventoryDefaults} from '../../../lib/inventory/newInventoryDefaults';
import { InventorySearchScreen, InventorySortSheet } from "./InventorySearchScreen";
import { cachedInventorySearch, cachedSearchFields, mobileSearchFields, DEFAULT_INVENTORY_SORT, type InventorySearchInput, type AdvancedSearchQuery, type InventorySort } from "../domain/search";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import {QuickSearchCatalog,supportsQuickSearch} from '../domain/quickSearch';
import {CatalogStore} from '../domain/catalogStore';
import {CATALOG_SYNC_MS,type CatalogDelta} from '../domain/catalogProtocol';
import {reusableThumbnail} from '../domain/thumbnailFreshness';
import type {ListPhotoCache} from '../domain/listPhotoCache';
import {useListPhoto} from './useListPhoto';
import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { SafeAreaView } from "react-native-safe-area-context";
import { InventoryEditor, type EditorPorts } from "../domain/editor";
import { mergeInventoryRead, mergeInventoryThumbnails, mergeInventoryGallery, type InventoryGallery, type InventoryThumbnail, type InventoryItem, type InventoryOptions } from "../domain/inventory";
import { SnapshotStore, type InventorySnapshot } from "../domain/snapshot";
import { InventoryEditorScreen } from "./InventoryEditorScreen";
import {StockSplitScreen,type StockSplitPorts} from './StockSplitScreen';
import {SoldOutScreen,type SoldOutPorts,type SoldOutSaved} from './SoldOutScreen';
import { colors } from "./theme";
import { canOpenTab, permittedTab, RESTRICTED_FEATURES, type MobileFeatures } from "../domain/access";
import { visibleDetailFields } from "../domain/detailFields";
import { InventoryPhotos } from "./InventoryPhotos";
import { NativeQuantityPlanningPanel } from "./QuantityPlanningPanel";
import type { QuantityPlanningPorts } from "../../../lib/inventory/quantityPlanning/useQuantityPlanning";
import {InventoryPhotoPreview} from './InventoryPhotoPreview';
import {BarcodeScanner} from "./BarcodeScanner";
import {SalesScreen, type SalesResponse} from "./SalesScreen";
import {ManagementScreen} from './ManagementScreen';
import type {FinanceView} from '../../../lib/finance/model';
import {initialAnalysisState,jstDay,type AnalysisPorts,type AnalysisState} from "../../../lib/inventory/analysisUi/model";
import { InventoryReadError } from "../domain/readError";
import { HomeScreen } from "./HomeScreen";
import {PriceEntry} from "./PriceEntry";
import {MessageEntry} from "./MessageEntry";
import {InventoryEditEntry} from './InventoryEditEntry';
import {priceHistorySearch,type PriceHistoryPorts} from '../domain/priceHistory';
import { OutboundEntry } from "./OutboundEntry";
import { PullToRefreshList } from "./PullToRefreshList";
import { DetailSwipeBack } from "./DetailSwipeBack";
import { deletionWarning, inventoryCopyDraft, removeConfirmedInventory, type DeleteRequest } from "../domain/inventoryActions";

type Tab = "home" | "inventory" | "outbound" | "sales";
type IconName = React.ComponentProps<typeof Ionicons>["name"];
const tabs: { key: Tab; label: string; icon: IconName }[] = [
  { key: "home", label: "ホーム", icon: "home" }, { key: "inventory", label: "在庫一覧", icon: "list" },
  { key: "outbound", label: "出庫", icon: "exit-outline" }, { key: "sales", label: "経営分析", icon: "stats-chart" },
];
export interface StaffAppPorts extends EditorPorts {
  snapshot: SnapshotStore;
  listPreferences?: ListPreferences;
  loadInventory: () => Promise<InventoryItem[]>;
  searchCatalogStore?:CatalogStore;
  listPhotoCache?:ListPhotoCache;
  syncSearchCatalog?:(hashes?:string[],fresh?:boolean)=>Promise<CatalogDelta>;
  searchInventory?: (input: InventorySearchInput) => Promise<{ items: InventoryItem[]; imagesDeferred?: boolean; hasMore: boolean; nextOffset?: number; total?: number | null; totalQuantity?: number | null }>;
  loadThumbnails?: (ids: string[]) => Promise<InventoryThumbnail[]>;
  loadOptions?: () => Promise<InventoryOptions>;
  loadCategories?: () => Promise<CategoryChoice[]>;
  analysis?: AnalysisPorts;
  monthlyGoals?:MonthlyGoalsPorts;
  openOffice?:()=>Promise<void>;
  openTurnoverDetails?:()=>Promise<void>;
  loadTurnover?:(signal?:AbortSignal)=>Promise<import('../../../lib/inventory/turnover/reportTypes').TurnoverReport>;
  openSaleOperation?:(operation:"purchases"|"invoice")=>Promise<void>;
  quantityPlanning?: QuantityPlanningPorts;
  analysisToday?:string;
  renderSaleOperation?:(operation:"purchases"|"invoice",close:()=>void)=>React.ReactNode;
  recalculateSales?: (signal?:AbortSignal)=>Promise<void>;
  loadSales?: (year:number,month:number,items?:boolean)=>Promise<SalesResponse>;
  loadFinance?:()=>Promise<FinanceView>;
  loadInventoryValue?:(month?:string)=>Promise<import('../../../lib/inventory/inventoryValue').InventoryValueView>;
  loadDetail?: (id: string, expectedVersion?: string) => Promise<InventoryItem>;
  loadEditableDetail?: (id: string, expectedVersion?: string) => Promise<InventoryItem>;
  loadPhotos?: (id: string) => Promise<InventoryGallery>;
  prepareDetail?: (id: string, expectedVersion: string) => void;
  clearPreparedDetails?: () => void;
  removeInventory?: (request: DeleteRequest) => Promise<void>;
  sell?: SoldOutPorts['sell'];
  split?: StockSplitPorts['split']; checkBarcode?: StockSplitPorts['checkBarcode'];
  partnerCatalog?: CatalogSelectionPorts;
  wholesale?: WholesalePorts;
  markdown?: MarkdownPorts;
  openEcListings?:(page?:'markdown')=>Promise<void>;
  openEcListing?: () => Promise<void>;
}

export function StaffApp({ ports, offline, preview, onToggleOffline, onLogout, writesEnabled = false, canIssueDocuments = false, canSellInventory = false, features = RESTRICTED_FEATURES, previewAccount, onTogglePreviewAccount, openQuantitySettings, canManagePartnerCatalog = false, partnerCatalogAccessRevoked = false }: {
  ports: StaffAppPorts; offline: boolean; preview?: boolean; onToggleOffline?: () => void; onLogout?: () => void; writesEnabled?: boolean;
  partnerCatalogAccessRevoked?: boolean; canManagePartnerCatalog?: boolean; canIssueDocuments?: boolean; canSellInventory?: boolean; features?: MobileFeatures; previewAccount?: string; onTogglePreviewAccount?: () => void; openQuantitySettings?: () => Promise<void>;
}) {
  const wholesaleController=useMemo(()=>ports.wholesale?new WholesaleController(ports.wholesale):undefined,[ports.wholesale]);
  const [wholesaleOpen,setWholesaleOpen]=useState(false);
  const markdownController=useMemo(()=>ports.markdown?new MarkdownController(ports.markdown):undefined,[ports.markdown]);
  const [markdownOpen,setMarkdownOpen]=useState(false);
  const [partnerCatalogOpen,setPartnerCatalogOpen]=useState(false);
  useEffect(()=>{if(partnerCatalogAccessRevoked){setPartnerCatalogOpen(false);}},[partnerCatalogAccessRevoked]);
  const [scanSearch,setScanSearch]=useState(false);
  const [priceEntryOpen,setPriceEntryOpen]=useState(false);
  const [procurementOpen,setProcurementOpen]=useState(false);
  const [messagesOpen,setMessagesOpen]=useState(false);
  const [inventoryEditOpen,setInventoryEditOpen]=useState<SelectionRequest|null>(null);
  const [inventoryEditHidden,setInventoryEditHidden]=useState(false);
  const [inventoryEditFinished,setInventoryEditFinished]=useState(false);
  const [selecting,setSelecting]=useState(false);
  const [editIds,setEditIds]=useState<Set<string>>(()=>new Set());
  const toggleEditId=(id:string)=>setEditIds(current=>{const next=new Set(current);if(next.has(id))next.delete(id);else if(next.size<MAX_EDIT_SELECTION)next.add(id);return next;});
  const openSelection=(mode:SelectionAction)=>{if(inventoryEditOpen){setInventoryEditHidden(false);return;}if(editIds.size){setInventoryEditHidden(false);setInventoryEditFinished(false);setInventoryEditOpen({ids:[...editIds],mode,requestId:ports.newMutationId()});}};
  const [creating,setCreating]=useState(false);
  const [managementResetKey,setManagementResetKey]=useState(0);
  const [analysisNavigationRevision,setAnalysisNavigationRevision]=useState(0);
  const [salesState,setSalesState] = useState(()=>initialAnalysisState(ports.analysisToday ?? jstDay()));
  const [legacyMonth,setLegacyMonth] = useState(()=>{
    const [year,month] = (ports.analysisToday ?? jstDay()).split('-').map(Number);
    return {year,month};
  });
  const changeAnalysis = (change:Partial<AnalysisState>) => setSalesState(current=>({...current,...change}));
  const salesDetail = useRef(false);
  const openSaleOperation=(operation:"purchases"|"invoice")=>{if(ports.openSaleOperation){void ports.openSaleOperation(operation).catch(()=>Alert.alert('画面を開けませんでした','通信状態を確認して、もう一度お試しください。'));}else setSaleOperation(operation);};
  const [saleOperation,setSaleOperation]=useState<"purchases"|"invoice"|null>(null);
  const [requestedTab, setTab] = useState<Tab>("home");
  // Filter the screen as well as navigation, including when access changes on an open screen.
  const tab = permittedTab(requestedTab, features);
  const visibleTabs = tabs.filter(item => canOpenTab(item.key, features));
  useEffect(() => { if (requestedTab !== tab) setTab(tab); }, [requestedTab, tab]);
  const [snapshot, setSnapshot] = useState<InventorySnapshot | null>(null);
  const [selected, setSelected] = useState<InventoryItem | null>(null);
  const [photoPreview,setPhotoPreview]=useState<InventoryItem|null>(null);
  const [editor, setEditor] = useState<InventoryEditor | null>(null);
  const editorRef = useRef(editor);
  editorRef.current = editor;
  useEffect(() => {
    if (!selected?.photosDeferred || !ports.loadPhotos) return;
    const {id, updatedAt} = selected;
    let active = true;
    void ports.loadPhotos(id).then(gallery => {
      if (!active) return;
      if (gallery.id !== id || gallery.updatedAt !== updatedAt) throw new Error('GALLERY_VERSION_CHANGED');
      editorRef.current?.receiveGallery(gallery);
      setSelected(current => current ? mergeInventoryGallery(current, gallery) : current);
      const cached = snapshotRef.current;
      if (cached) {
        const items = cached.items.map(item => mergeInventoryGallery(item, gallery));
        if (items.some((item, index) => item !== cached.items[index])) {
          snapshotRef.current = { ...cached, items }; setSnapshot(snapshotRef.current);
          void ports.snapshot.write(items, cached.fetchedAt).catch(() => {});
        }
      }
    }).catch(() => {
      if (!active) return;
      editorRef.current?.galleryFailed(id, updatedAt);
      setSelected(current => current?.id === id && current.updatedAt === updatedAt ? { ...current, photosDeferred: false, photosComplete: false } : current);
    });
    return () => { active = false; };
  }, [selected?.id, selected?.updatedAt, selected?.photosDeferred, ports.loadPhotos]);
  const retryPhotos = () => {
    editorRef.current?.retryGallery();
    setSelected(current => current ? { ...current, photosDeferred: true } : current);
  };
  const [splitting,setSplitting]=useState<InventoryItem|null>(null);
  const [selling,setSelling]=useState<InventoryItem|null>(null);
  const [deleteTarget, setDeleteTarget] = useState<InventoryItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const deleteBusy = useRef(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [serverRows, setServerRows] = useState<InventoryItem[] | null>(null);
  const [advanced,setAdvanced]=useState<AdvancedSearchQuery>({combinator:"AND",conditions:[]});
  const [sort,setSort]=useState<InventorySort>(DEFAULT_INVENTORY_SORT);
  const [searchOpen,setSearchOpen]=useState(false);
  const [sortOpen,setSortOpen]=useState(false);
  const [options,setOptions]=useState<InventoryOptions|null>(null);
  const [filterCategories,setFilterCategories]=useState<CategoryChoice[]|null>(null);
  const [categoryLoading,setCategoryLoading]=useState(false);
  const [categoryError,setCategoryError]=useState<string|null>(null);
  const categoryReadAt=useRef(0);
  const categoryReadPending=useRef(false);
  const [total,setTotal]=useState<number|null>(null);
  const [totalQuantity,setTotalQuantity]=useState<number|null>(null);
  const [hasMore, setHasMore] = useState(false);
  const nextOffset = useRef(0);
  const [detailLoading, setDetailLoading] = useState(false);
  const detailGeneration = useRef(0);
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [searchRequest,setSearchRequest]=useState(0);
  useEffect(()=>{setEditIds(new Set());setSelecting(false);},[query,JSON.stringify(categoryIds),JSON.stringify(advanced)]);
  const listOffset=useRef(0);
  const sortChosen=useRef(false);
  const [categoryPicker, setCategoryPicker] = useState(false);
  const [feature, setFeature] = useState<string | null>(null);
  const generation = useRef(0);
  const imageGeneration = useRef(0);
  const quick=useRef(new QuickSearchCatalog());
  const catalogPending=useRef<Promise<void>|null>(null);
  const [catalogRevision,setCatalogRevision]=useState(0);
  const [catalogSyncing,setCatalogSyncing]=useState(false);
  const [catalogWarning,setCatalogWarning]=useState<string|null>(null);
  const [photoWarning,setPhotoWarning]=useState<string|null>(null);
  const catalogEpoch=useRef(0);
  const catalogDirty=useRef(false);
  const persistTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const alive=useRef(true);
  const appActive=useRef(true);
  const selectPhotos=(observedAt?:number)=>{
    const state=quick.current.state();
    if(state&&quick.current.ready())void ports.listPhotoCache?.select(state.items,observedAt??Date.parse(state.checkedAt));
  };
  const persistCatalog=()=>{
    clearTimeout(persistTimer.current);
    persistTimer.current=setTimeout(()=>{
      const state=quick.current.state();
      if(alive.current&&state&&ports.searchCatalogStore)void ports.searchCatalogStore.write(state).catch(()=>{if(alive.current)setCatalogWarning('この端末に検索データを保存できません。現在の検索は利用できます。');});
    },400);
  };
  // Opening/resuming the app needs an immediate synchronization, but not a
  // full base-table scan. Authoritative reads are reserved for a local edit or
  // the user's explicit refresh; the compact index already tracks all writes.
  const ensureCatalog=async(force=false,authoritative=false):Promise<void>=>{
    if(!appActive.current||offline||!ports.syncSearchCatalog)return;
    if(catalogPending.current){await catalogPending.current;if(authoritative&&alive.current)return ensureCatalog(true,true);return;}
    if(!force&&!quick.current.needsSync())return;
    const version=quick.current.version();
    const epoch=catalogEpoch.current;
    setCatalogSyncing(true);
    const task=(async()=>{
      try{
        const delta=await ports.syncSearchCatalog!(quick.current.manifest(),authoritative||catalogDirty.current);
        if(alive.current&&epoch===catalogEpoch.current&&quick.current.accept(delta,version)){
          catalogDirty.current=false;setCatalogWarning(null);persistCatalog();
          selectPhotos();
          if(delta.buckets.length){
            const current=snapshotRef.current;
            if(current){
              const items=quick.current.reconcile(current.items),next={...current,items};
              snapshotRef.current=next;setSnapshot(next);
              void ports.snapshot.write(items,next.fetchedAt).catch(()=>{});
            }
            setCatalogRevision(n=>n+1);
          }
        }
      }catch{if(alive.current&&epoch===catalogEpoch.current)setCatalogWarning('最新情報を確認できません。保存済みの情報を表示しています。下に引くと再確認できます。');}
      finally{if(alive.current&&epoch===catalogEpoch.current)setCatalogSyncing(false);}
    })();
    catalogPending.current=task;
    try{await task;}finally{if(catalogPending.current===task)catalogPending.current=null;}
  };
  useEffect(()=>{
    alive.current=true;const epoch=++catalogEpoch.current;
    const version=quick.current.version();
    // Authorization is checked by LiveApp before mounting. A saved catalogue is not a login credential.
    const restore=ports.searchCatalogStore?.read().then(state=>{
      if(state&&alive.current&&epoch===catalogEpoch.current&&quick.current.restore(state,version)){setCatalogRevision(n=>n+1);selectPhotos();}
    }).catch(()=>{if(alive.current)setCatalogWarning('端末の検索データを再作成しています。');});
    void Promise.resolve(restore).then(()=>{if(epoch===catalogEpoch.current)void ensureCatalog(true);});
    const timer=setInterval(()=>{if(appActive.current)void ensureCatalog();},CATALOG_SYNC_MS);
    const state=AppState.addEventListener('change',value=>{
      appActive.current=value==='active';
      if(value==='active')void ensureCatalog(true);
    });
    return()=>{alive.current=false;catalogEpoch.current++;clearInterval(timer);clearTimeout(persistTimer.current);state.remove();};
  },[ports,offline]);

  useEffect(()=>{
    const cache=ports.listPhotoCache;if(!cache)return;
    const active=()=>cache.setActive(!offline&&appActive.current&&(typeof document==='undefined'||document.visibilityState==='visible'));
    active();const unsubscribe=cache.subscribe(()=>setPhotoWarning(cache.status().warning));
    const app=AppState.addEventListener('change',()=>active());
    const defer=()=>cache.defer();
    if(typeof document!=='undefined'){
      document.addEventListener('visibilitychange',active);
      for(const event of ['pointerdown','touchmove','wheel','keydown'])document.addEventListener(event,defer,{passive:true});
    }
    return()=>{cache.setActive(false);unsubscribe();app.remove();if(typeof document!=='undefined'){document.removeEventListener('visibilitychange',active);for(const event of ['pointerdown','touchmove','wheel','keydown'])document.removeEventListener(event,defer);}};
  },[ports,offline]);

  const thumbnailBusy=useRef(new Set<string>());
  const thumbnailDone=useRef(new Map<string,number>());
  const thumbnailRequests=useRef(0);
  const thumbnailWaiting=useRef<InventoryItem[]>([]);
  const loadVisibleThumbnails=async(items:InventoryItem[])=>{
    if(offline||!ports.loadThumbnails)return;
    if(thumbnailRequests.current>=2){thumbnailWaiting.current=items;return;}
    const wanted=items.filter(i=>!ports.listPhotoCache?.has(i)&&!reusableThumbnail(i.thumbnailUrl)&&!thumbnailBusy.current.has(`${i.id}:${i.updatedAt}`)&&Date.now()-(thumbnailDone.current.get(`${i.id}:${i.updatedAt}`)??0)>60000).slice(0,12);
    if(!wanted.length)return;
    thumbnailRequests.current++;
    ports.listPhotoCache?.foregroundBusy(true);
    const keys=wanted.map(i=>`${i.id}:${i.updatedAt}`);keys.forEach(k=>thumbnailBusy.current.add(k));
    try{
      const thumbnails=await ports.loadThumbnails(wanted.map(i=>i.id));
      if(!alive.current)return;
      ports.listPhotoCache?.hint(thumbnails);
      keys.forEach(k=>thumbnailDone.current.set(k,Date.now()));
      while(thumbnailDone.current.size>500)thumbnailDone.current.delete(thumbnailDone.current.keys().next().value!);
      // Merge by ID + version only; a later search must not discard a useful shared thumbnail.
      setServerRows(rows=>rows&&mergeInventoryThumbnails(rows,thumbnails));
      const current=snapshotRef.current;
      if(current){const next={...current,items:mergeInventoryThumbnails(current.items,thumbnails)};snapshotRef.current=next;setSnapshot(next);}
    }catch{/* Keep a usable text list; a later refresh retries photos. */}
    finally{
      keys.forEach(k=>thumbnailBusy.current.delete(k));thumbnailRequests.current--;
      ports.listPhotoCache?.foregroundBusy(thumbnailRequests.current>0);
      const waiting=thumbnailWaiting.current;thumbnailWaiting.current=[];
      if(alive.current&&waiting.length)void thumbnailLoader.current(waiting);
    }
  };
  const thumbnailLoader=useRef(loadVisibleThumbnails);thumbnailLoader.current=loadVisibleThumbnails;
  const viewabilityConfig=useRef({itemVisiblePercentThreshold:5,minimumViewTime:120}).current;
  const viewableChanged=useRef(({viewableItems}:{viewableItems:{item:InventoryItem}[]})=>{void thumbnailLoader.current(viewableItems.map(v=>v.item));}).current;

  useEffect(() => {
    let active = true;
    ports.snapshot.read().then((cached) => { if (active) setSnapshot((current) => current ?? (cached?{...cached,items:quick.current.reconcile(cached.items)}:null)); })
      .catch(() => { if (active) setError("保存済みの在庫を読み込めませんでした。"); });
    return () => { active = false; generation.current++; imageGeneration.current++; detailGeneration.current++; };
  }, [ports]);

  useEffect(()=>{
    let active=true;
    if (!offline && ports.loadOptions) void ports.loadOptions().then(value=>{if(active){setOptions(value);if(value.categories.length)categoryReadAt.current=Date.now();}}).catch(()=>{});
    return ()=>{active=false;};
  },[ports,offline]);
  const searchFields=useMemo(()=>withFilterCategories(options?.searchFields ? mobileSearchFields(options.searchFields,features) : options ? mobileSearchFields(buildSearchFieldDefs([],{categories:options.categories.map(name=>({id:name,name})),locations:options.locations.map(name=>({id:name,name})),statuses:options.statuses}),features) : cachedSearchFields([],features),filterCategories),[options,filterCategories,features.sales,features.ecListing]);
  const reloadFilterCategories=async()=>{
    if(categoryReadPending.current)return;
    if(offline){setCategoryError('通信できる場所でカテゴリを再読み込みしてください。');return;}
    categoryReadPending.current=true;setCategoryLoading(true);setCategoryError(null);
    try{
      let choices:CategoryChoice[];
      if(ports.loadCategories)choices=await ports.loadCategories();
      else if(ports.loadOptions){const value=await ports.loadOptions();choices=value.searchFields?.find(f=>f.key==='categoryId')?.options??value.categories.map(name=>({value:name,label:name}));if(alive.current)setOptions(value);}
      else throw Error('CATEGORY_UNAVAILABLE');
      if(!validCategoryChoices(choices))throw Error('CATEGORY_UNAVAILABLE');
      if(alive.current){setFilterCategories(choices);categoryReadAt.current=Date.now();}
    }catch{if(alive.current)setCategoryError('カテゴリを読み込めませんでした。再読み込みしてください。');}
    finally{categoryReadPending.current=false;if(alive.current)setCategoryLoading(false);}
  };
  useEffect(()=>{
    let active=true;
    void ports.listPreferences?.read().then(saved=>{
      if(active&&saved&&!sortChosen.current&&searchFields.some(f=>f.key===saved.field))setSort(saved);
    });
    return ()=>{active=false;};
  },[ports,searchFields]);
  const applySort=(value:InventorySort)=>{
    sortChosen.current=true;setSort(value);setSortOpen(false);listOffset.current=0;
    void ports.listPreferences?.write(value).catch(()=>setError('並び順を記憶できませんでした。現在の表示には反映されています。'));
  };
  const submitSearch=()=>{listOffset.current=0;setSearchRequest(n=>n+1);};
  const changeQuery=(value:string)=>{listOffset.current=0;setQuery(value);};
  const priceHistoryPorts=useMemo<PriceHistoryPorts|undefined>(()=>features.sales&&ports.loadDetail?{
    features,detail:ports.loadDetail,thumbnails:ports.loadThumbnails,
    search:async(q,offset)=>{
      const input=priceHistorySearch(q,offset),local=quick.current.search(input,searchFields);
      if(local)return {...local,items:local.items.map(item=>reusableThumbnail(item.thumbnailUrl)?item:{...item,thumbnailUrl:null})};
      if(!ports.searchInventory||offline)throw Error('検索データを取得できません。');
      return ports.searchInventory(input);
    },
  }:undefined,[features,ports,searchFields,offline]);
  const lastSearchRequest=useRef(0);
  const refresh = async (append = false,force = false) => {
    if (append && loading) return;
    const currentGeneration = ++generation.current;
    if (!append) imageGeneration.current++;
    setLoading(true); setError(null);
    try {
      if(force){await ensureCatalog(true,true);thumbnailDone.current.clear();}
      const input = { q: query, categoryIds, advanced, sort, offset: append ? nextOffset.current : 0 };
      const local=quick.current.search(input,searchFields);
      const online = local?true:await ports.online();
      if (currentGeneration !== generation.current) return;
      if (!online) { setError("【圏外です】"); return; }
      const page = local??(ports.searchInventory ? await ports.searchInventory(input) : null);
      const previousById=new Map((snapshotRef.current?.items??[]).map(item=>[item.id,item]));
      const received = page ? page.items.map(item=>local&&previousById.get(item.id)?.updatedAt===item.updatedAt?previousById.get(item.id)!:item) : await ports.loadInventory();
      if (currentGeneration !== generation.current) return;
      const fresh = mergeInventoryRead(snapshotRef.current?.items ?? [], received, page?.imagesDeferred).map(item=>reusableThumbnail(item.thumbnailUrl)?item:{...item,thumbnailUrl:null});
      const items = page ? [...fresh, ...(snapshotRef.current?.items ?? []).filter(row => !fresh.some(item => item.id === row.id))].slice(0, 500) : fresh;
      if (page) {
        setServerRows(previous => append ? [...(previous ?? []), ...fresh.filter(item => !previous?.some(row => row.id === item.id))] : fresh);
        nextOffset.current = page.nextOffset ?? ((append ? nextOffset.current : 0) + received.length);
        setTotal(page.total ?? null);setTotalQuantity(page.totalQuantity ?? null);
        setHasMore(page.hasMore);
      }
      const fetchedAt = new Date().toISOString();
      const next = { schema: 1 as const, owner: "current", items, fetchedAt };
      snapshotRef.current = next; setSnapshot(next);
      // Rendering/refresh completion must not wait for the offline copy or image lookups.
      if(!local)void ports.snapshot.write(items, fetchedAt).catch(() => {
        if (currentGeneration === generation.current) setError("在庫を読み込みましたが、この端末に圏外用のデータを保存できませんでした。");
      });
      if(page?.imagesDeferred&&!offline)void loadVisibleThumbnails(fresh.slice(0,10));
    } catch {
      if (currentGeneration === generation.current) setError("在庫を読み込めませんでした。保存済みの在庫があれば表示します。");
    } finally {
      if (currentGeneration === generation.current) setLoading(false);
    }
  };
  const closeWholesale = () => {
    setWholesaleOpen(false);
    ports.clearPreparedDetails?.();
    listOffset.current = 0;
    // A wholesale allocation may split a record or update its category/date.
    // Refresh the shared search catalog before returning to the cached list.
    void refresh(false, true);
  };
  useEffect(() => {
    const immediate=lastSearchRequest.current!==searchRequest;lastSearchRequest.current=searchRequest;
    // Invalidate an older response immediately when search changes.
    generation.current++;
    imageGeneration.current++;
    if(quick.current.ready()&&supportsQuickSearch({q:query,categoryIds,advanced,sort})){void refresh();void ensureCatalog();return;}
    setServerRows(null); setHasMore(false); setTotal(null);setTotalQuantity(null);
    if(query||categoryIds.length)void ensureCatalog();
    const timer = setTimeout(() => { void refresh(); }, immediate ? 0 : 250);
    return () => clearTimeout(timer);
  }, [ports, query, categoryIds, advanced, sort, searchRequest, searchFields, supportsQuickSearch({q:query,categoryIds,advanced,sort})?catalogRevision:0,offline]); // Reconnection never submits edits.

  const updateSavedItem = (item: InventoryItem) => {
    quick.current.update([item]);
    catalogDirty.current=true;persistCatalog();selectPhotos(Date.now());
    setServerRows(rows => rows ? [item,...rows.filter(row=>row.id!==item.id)] : null);
    const items = [item,...(snapshot?.items ?? []).filter(row=>row.id!==item.id)].slice(0,500);
    // Only this record was refreshed; preserve the list's last-fetch timestamp.
    const fetchedAt = snapshot?.fetchedAt ?? new Date().toISOString();
    setSnapshot({ schema: 1, owner: "current", fetchedAt, items });
    void ports.snapshot.write(items, fetchedAt).catch(() => setError("変更は保存済みですが、端末の保存データを更新できませんでした。"));
    if (ports.searchInventory) void refresh();
  };
  const saved = (item: InventoryItem) => {
    updateSavedItem(item);
    setEditor(null); setSelected(null); setTab("inventory");
  };
  const sold = ({sold,source}:SoldOutSaved) => {
    quick.current.update(source.id===sold.id?[sold]:[source,sold]);
    catalogDirty.current=true;persistCatalog();selectPhotos(Date.now());
    const changed=new Map([source,sold].map(item=>[item.id,item]));
    const items=[...changed.values(),...(snapshot?.items??[]).filter(item=>!changed.has(item.id))].slice(0,500);
    const fetchedAt=snapshot?.fetchedAt??new Date().toISOString();
    setSnapshot({schema:1,owner:'current',fetchedAt,items});
    setServerRows(rows=>rows?[...changed.values(),...rows.filter(item=>!changed.has(item.id))]:null);
    void ports.snapshot.write(items,fetchedAt).catch(()=>setError('保存済みですが、端末の保存データを更新できませんでした。'));
    setSelling(null);setSelected(sold);setTab('inventory');
    if(ports.searchInventory)void refresh();
  };
  const startCreate=async()=>{
    if(creating)return;
    if(!writesEnabled){setError("在庫を登録する権限がありません。");return;}
    setCreating(true);setError(null);
    let createOptions:InventoryOptions=options??{categories:[],locations:[],statuses:[]};
    try{if(!options&&ports.loadOptions){
      if(!await ports.online())throw Error('offline');
      createOptions=await ports.loadOptions();setOptions(createOptions);
    }}
    catch{setError("登録に必要なカテゴリ・保管場所を取得できませんでした。通信が戻ってから新規登録を押してください。");setCreating(false);return;}
    const defaults=newInventoryDefaults(createOptions.categories.map(name=>({name})),createOptions.locations.map(name=>({name})));
    const item:InventoryItem={id:ports.newMutationId(),sku:"保存時に自動採番",name:"",quantity:1,unit:"",location:defaults.location?.name??"",category:defaults.category?.name??"",condition:"",statusId:null,
      note:"",barcode:"",plannedSalePrice:null,thumbnailUrl:null,updatedAt:new Date().toISOString(),details:{},photos:[],photosComplete:true,
      statusOptions:createOptions.statuses,categoryOptions:createOptions.categories,locationOptions:createOptions.locations};
    setEditor(new InventoryEditor(item,ports,true));setCreating(false);
  };
  const leaveEditor = () => { setEditor(null); setError(null); setTab("inventory"); };
  const returnFromDetail = () => {
    detailGeneration.current++; setDetailLoading(false); setSelected(null); setFeature(null); setError(null);
    setTab(salesDetail.current ? "sales" : "inventory");
    salesDetail.current = false;
  };
  const startCopy = () => {
    if (!selected || !writesEnabled || detailLoading) return;
    if (!selected.detailLoadedAt || !selected.photosComplete) { setError("写真を含む商品詳細を読み込んでからコピーしてください。"); return; }
    const draft = inventoryCopyDraft(selected, ports.newMutationId(), new Date().toISOString());
    setError(null);
    setEditor(new InventoryEditor(draft, ports, true, { id: selected.id, updatedAt: selected.updatedAt }));
  };
  const confirmDelete = async () => {
    if (!deleteTarget || !ports.removeInventory || !writesEnabled || deleteBusy.current) return;
    deleteBusy.current = true; setDeleting(true); setDeleteError(null);
    try {
      await removeConfirmedInventory(deleteTarget, { online: ports.online, removeInventory: ports.removeInventory });
      quick.current.update([],[deleteTarget.id]);
      catalogDirty.current=true;persistCatalog();selectPhotos(Date.now());
      generation.current++; detailGeneration.current++; setLoading(false); setDetailLoading(false);
      const items = (snapshotRef.current?.items ?? []).filter(item => item.id !== deleteTarget.id);
      const fetchedAt = snapshotRef.current?.fetchedAt ?? new Date().toISOString();
      const next = { schema: 1 as const, owner: "current", items, fetchedAt };
      snapshotRef.current = next; setSnapshot(next);
      setServerRows(rows => rows?.filter(item => item.id !== deleteTarget.id) ?? null);
      setSelected(null); setDeleteTarget(null); setTab("inventory"); setError(null);
      try { await ports.snapshot.write(items, fetchedAt); }
      catch { setError("商品は削除しましたが、端末の保存データを更新できませんでした。再読み込みしてください。"); }
      if (ports.searchInventory) void refresh();
    } catch (error) { setDeleteError(deletionWarning(error)); }
    finally { deleteBusy.current = false; setDeleting(false); }
  };
  const openItem = async (item: InventoryItem, freshlyLoaded = false) => {
    const timing = detailTiming('screen');
    const attempt = ++detailGeneration.current;
    setSelected(item); setError(null); setDetailLoading(false);
    if (!ports.loadDetail) return;
    setDetailLoading(true);
    try {
      const online = await ports.online();
        timing('online');
      if (attempt !== detailGeneration.current) return;
      if (!online) {
        if (!item.detailLoadedAt) setError("【圏外です】この商品の詳細は未取得です。保存済みの基本情報を表示しています。");
        return;
      }
      const loaded = freshlyLoaded ? item : await (ports.loadEditableDetail ?? ports.loadDetail)(item.id,item.updatedAt);
      timing('loaded');
      // Keep the existing preview while the separately authorized gallery loads.
      const detail = loaded.photosDeferred ? { ...loaded, thumbnailUrl: loaded.thumbnailUrl ?? item.thumbnailUrl } : loaded;
      if (attempt !== detailGeneration.current) return;
      if (detail.id !== item.id) throw new Error("Detail identity mismatch");
      if(quick.current.observe(detail)){selectPhotos(Date.now());persistCatalog();}
      setSelected(detail);
      const current = snapshotRef.current;
      if (current) {
        const next = { ...current, items: current.items.map(row => row.id === detail.id ? detail : row) };
        snapshotRef.current = next; setSnapshot(next);
        // The fresh server response already made editing safe. Offline storage
        // must not keep every detail action disabled while IndexedDB is busy.
        void ports.snapshot.write(next.items, next.fetchedAt).catch(() => {
          if (attempt === detailGeneration.current) setError("最新の商品詳細を表示していますが、圏外用の保存ができませんでした。");
        });
      }
    } catch (error) {
      if (attempt !== detailGeneration.current) return;
      if (error instanceof InventoryReadError && error.code === "not_found") {
        quick.current.update([],[item.id]);
        catalogDirty.current=true;persistCatalog();selectPhotos(Date.now());
        // Only an authenticated 404 confirms deletion. Keep cached records on network/server failures.
        setSelected(null); setTab("inventory");
        setServerRows(rows => rows?.filter(row => row.id !== item.id) ?? null);
        const current = snapshotRef.current;
        if (current) {
          const next = { ...current, items: current.items.filter(row => row.id !== item.id) };
          snapshotRef.current = next; setSnapshot(next);
          try { await ports.snapshot.write(next.items, next.fetchedAt); } catch {}
        }
        setError("この商品は自社システムから削除されています。一覧から取り除きました。");
      } else setError("商品詳細を読み込めませんでした。保存済みの情報を表示しています。");
    } finally { if (attempt === detailGeneration.current) {setDetailLoading(false); timing('ready');} }
  };
  const serverResults = !!ports.searchInventory && serverRows !== null;
  const rows = serverResults ? serverRows! : !offline && !!ports.searchInventory && !error ? [] : cachedInventorySearch(snapshot?.items ?? [],{q:query,categoryIds,advanced,sort},searchFields);
  const preparationKey = rows.slice(0,2).map(row => `${row.id}:${row.updatedAt}`).join('|');
  useEffect(() => {
    if (offline) ports.clearPreparedDetails?.();
    if (offline || selecting || selected || tab !== 'inventory' || !query.trim() || loading || !ports.prepareDetail) return;
    const targets = rows.slice(0,2);
    const timer = setTimeout(() => {for (const item of targets) ports.prepareDetail?.(item.id,item.updatedAt);}, 300);
    return () => clearTimeout(timer);
  }, [ports, offline, selecting, selected, tab, query, loading, preparationKey]);
  const categoryChoices = searchFields.find(field=>field.key==='categoryId')?.options??[];
  const openCategoryPicker=()=>{setCategoryPicker(true);if(!categoryChoices.length||categoryError||Date.now()-categoryReadAt.current>60000)void reloadFilterCategories();};
  const categoryLabel=categoryIds.length===1?categoryChoices.find(c=>c.value===categoryIds[0])?.label??'カテゴリ':categoryIds.length?'カテゴリ '+categoryIds.length+'件':'カテゴリ';
  const title = feature ?? (selected ? "物品詳細" : tabs.find((item) => item.key === tab)!.label);

  return <SafeAreaView style={[s.safe, tab === "home" && !selected && !editor && { backgroundColor: "#F8F6F1" }]}>
    {preview && <View style={s.preview}>
      <Text style={s.previewText}>操作確認用・実在庫には反映しません</Text>
      <Pressable accessibilityRole="button" onPress={onToggleOffline}><Text style={s.previewLink}>{offline ? "通信を戻す" : "圏外を試す"}</Text></Pressable>
    </View>}
    {preview && onTogglePreviewAccount && <Pressable accessibilityRole="button" accessibilityLabel="表示確認アカウントを切り替え" onPress={onTogglePreviewAccount} style={s.accountPreview}><Text style={s.previewText}>表示確認：{previewAccount}</Text><Text style={s.previewLink}>切り替え</Text></Pressable>}
    {inventoryEditOpen&&writesEnabled&&<View style={inventoryEditHidden?{display:'none'}:{flex:1}}><InventoryEditEntry selection={inventoryEditOpen} hidden={inventoryEditHidden}
      onClose={(changed,pending)=>{if(pending){setInventoryEditHidden(true);return;}setInventoryEditOpen(null);if(changed){ports.clearPreparedDetails?.();void refresh(false,true);}}}
      onFinished={changed=>{setInventoryEditFinished(true);if(changed){ports.clearPreparedDetails?.();void refresh(false,true);}}}/></View>}
    {features.ecListing&&!saleOperation&&(markdownOpen||wholesaleOpen||(tab==='home'&&!selected&&!editor&&!feature&&!inventoryEditOpen&&!procurementOpen&&!messagesOpen&&!priceEntryOpen&&!selling&&!splitting&&!searchOpen&&!scanSearch&&!partnerCatalogOpen))&&<View accessibilityRole="tablist" style={{flexDirection:'row',borderBottomWidth:1,borderColor:colors.border}}>{ports.openEcListings&&<Pressable accessibilityRole="link" accessibilityLabel="EC出品（Webで開く）" onPress={()=>{if(wholesaleOpen&&(wholesaleController?.state.saving||!wholesaleController?.canLeave))return;void ports.openEcListings!().catch(()=>Alert.alert('EC出品を開けませんでした','通信状態を確認して、もう一度お試しください。'));}} style={{flex:1,minHeight:44,alignItems:'center',justifyContent:'center'}}><Text>EC出品 ↗</Text></Pressable>}{ports.wholesale&&<Pressable accessibilityRole="tab" accessibilityState={{selected:wholesaleOpen}} aria-selected={wholesaleOpen} onPress={()=>{setMarkdownOpen(false);setWholesaleOpen(true);}} style={{flex:1,minHeight:44,alignItems:'center',justifyContent:'center',backgroundColor:wholesaleOpen?'#E2EAE4':undefined}}><Text>業販</Text></Pressable>}{ports.markdown&&<Pressable accessibilityRole="tab" accessibilityState={{selected:markdownOpen}} aria-selected={markdownOpen} onPress={()=>{if(wholesaleOpen&&(wholesaleController?.state.saving||!wholesaleController?.canLeave))return;if(wholesaleOpen)closeWholesale();setMarkdownOpen(true);}} style={{flex:1,minHeight:44,alignItems:'center',justifyContent:'center',backgroundColor:markdownOpen?'#E2EAE4':undefined}}><Text>値下げ</Text></Pressable>}</View>}
    {markdownOpen&&ports.openEcListings&&<Pressable accessibilityRole="link" accessibilityLabel="連携情報の更新・価格確認・試算をWebで開く" onPress={()=>void ports.openEcListings!('markdown').catch(()=>Alert.alert('値下げを開けませんでした','通信状態を確認して、もう一度お試しください。'))} style={{minHeight:44,padding:12}}><Text>連携情報の更新・価格確認・試算をWebで開く ↗</Text><Text style={{fontSize:12,marginTop:4}}>情報が古い場合はWeb画面の①で更新し、②選択商品の価格確認→③結果待ち→④試算へ進めます。</Text></Pressable>}
    {saleOperation && canIssueDocuments ? (ports.renderSaleOperation ? ports.renderSaleOperation(saleOperation,()=>setSaleOperation(null)) : saleOperation==='purchases' ? <PurchaseEntry onClose={()=>setSaleOperation(null)} onOpen={id=>{setSaleOperation(null);if(ports.loadDetail)void ports.loadDetail(id).then(item=>{setTab('inventory');void openItem(item,true);});}}/> : <DocumentEntry onClose={()=>setSaleOperation(null)}/>) : markdownOpen && ports.markdown && features.ecListing ? <><MarkdownScreen ports={ports.markdown} controller={markdownController} offline={offline} onClose={()=>setMarkdownOpen(false)}/><View style={s.tabBar}>{visibleTabs.map(item=><Pressable key={item.key} accessibilityRole="tab" accessibilityLabel={item.label} onPress={()=>{setMarkdownOpen(false);if(item.key==="sales")setManagementResetKey(value=>value+1);setTab(item.key);}} style={s.tab}><Ionicons name={item.icon} size={22} color={colors.orange}/><Text style={s.tabLabel}>{item.label}</Text></Pressable>)}</View></> : wholesaleOpen && ports.wholesale && features.ecListing ? <><WholesaleScreen ports={ports.wholesale} controller={wholesaleController} offline={offline} onClose={closeWholesale} onOpenInventory={ports.loadDetail?async id=>{const item=await ports.loadDetail!(id);closeWholesale();setTab("inventory");await openItem(item,true);}:undefined} onOpenWholesaleInventory={categoryId=>{listOffset.current=0;setQuery("");setCategoryIds([categoryId]);setAdvanced({combinator:"AND",conditions:[]});setSelected(null);setWholesaleOpen(false);setTab("inventory");submitSearch();}}/><View style={s.tabBar}>{visibleTabs.map(item=><Pressable key={item.key} accessibilityRole="tab" accessibilityLabel={item.label} onPress={()=>{closeWholesale();if(item.key==="sales")setManagementResetKey(value=>value+1);setTab(item.key);}} style={s.tab}><Ionicons name={item.icon} size={22} color={colors.orange}/><Text style={s.tabLabel}>{item.label}</Text></Pressable>)}</View></> : partnerCatalogOpen && ports.partnerCatalog && (canManagePartnerCatalog || offline) ? <><PartnerCatalogScreen ports={ports.partnerCatalog} offline={offline} onClose={()=>setPartnerCatalogOpen(false)}/><View style={s.tabBar}>{visibleTabs.map(item=><Pressable key={item.key} accessibilityRole="tab" accessibilityLabel={item.label} onPress={()=>{setPartnerCatalogOpen(false);if(item.key==="sales")setManagementResetKey(value=>value+1);setTab(item.key);}} style={s.tab}><Ionicons name={item.icon} size={22} color={colors.orange}/><Text style={s.tabLabel}>{item.label}</Text></Pressable>)}</View></> : inventoryEditOpen&&!inventoryEditHidden ? null : procurementOpen && writesEnabled ? <ProcurementEntry offline={offline} preview={preview} onClose={()=>setProcurementOpen(false)}/> : messagesOpen && writesEnabled ? <MessageEntry onClose={()=>setMessagesOpen(false)}/> : priceEntryOpen && writesEnabled ? <PriceEntry historyPorts={priceHistoryPorts} onClose={()=>{setPriceEntryOpen(false);void refresh(false,true);}}/> : splitting && writesEnabled && ports.split && ports.checkBarcode && ports.uploadPhoto ? <StockSplitScreen item={splitting} ports={{newMutationId:ports.newMutationId,split:ports.split,uploadPhoto:ports.uploadPhoto,checkBarcode:ports.checkBarcode}} onCancel={()=>setSplitting(null)} onSaved={({source,split})=>{setSplitting(null);sold({source,sold:split});}}/> : selling && canSellInventory && ports.sell ? <SoldOutScreen item={selling} ports={{newMutationId:ports.newMutationId,sell:ports.sell}} onCancel={()=>setSelling(null)} onSaved={sold}/> : editor ? <InventoryEditorScreen onRetryPhotos={ports.loadPhotos ? retryPhotos : undefined} editor={editor} onLeave={leaveEditor} onSaved={item=>{saved(item);setSelected(item);}} onQrSaved={updateSavedItem} onPhotoDeleted={item=>{updateSavedItem(item);setSelected(item);}} features={features} /> : searchOpen ? <InventorySearchScreen value={advanced} fields={searchFields} onClose={()=>setSearchOpen(false)} onApply={value=>{listOffset.current=0;setAdvanced(value);setSearchOpen(false);submitSearch();}}/> : <DetailSwipeBack enabled={!!selected && !feature && !deleteTarget && !scanSearch && !sortOpen && !categoryPicker && !photoPreview} onBack={returnFromDetail}>
      {inventoryEditOpen&&inventoryEditHidden&&<Pressable accessibilityRole="button" onPress={()=>setInventoryEditHidden(false)} style={s.backgroundNotice}><Text style={s.selectText}>{inventoryEditFinished?'編集処理の結果を確認':'編集処理を継続しています · 結果を確認'}</Text></Pressable>}
      <View style={s.header}>
        <View style={[s.headerSide, selected && {width:88}]}>{(selected || feature) && <Pressable accessibilityRole="button" accessibilityLabel="戻る" onPress={selected ? returnFromDetail : () => setFeature(null)} style={s.round}><Ionicons name="chevron-back" size={27} color={colors.text} /></Pressable>}</View>
        <Text style={s.title}>{title}</Text>
        <View style={[s.headerSide, selected && {width:88,flexDirection:"row"}]}>{selected && !selected.mergedIntoInventoryId && writesEnabled && <>
          <Pressable accessibilityRole="button" accessibilityLabel="この商品をコピーして新規登録" accessibilityHint={!selected.photosComplete?'写真の読み込み完了後に利用できます':undefined} disabled={detailLoading||!selected.detailLoadedAt||!selected.photosComplete} onPress={startCopy} style={s.round}><Ionicons name="copy-outline" size={23} color={detailLoading||!selected.detailLoadedAt||!selected.photosComplete?colors.muted:colors.blue}/></Pressable>
          {ports.removeInventory && <Pressable accessibilityRole="button" accessibilityLabel="この商品を削除" disabled={detailLoading || !selected.detailLoadedAt} onPress={()=>{setDeleteError(null);setDeleteTarget(selected);}} style={s.round}><Ionicons name="trash-outline" size={23} color={colors.danger}/></Pressable>}
        </>}{tab === "inventory" && !selected && <Pressable accessibilityRole="button" accessibilityLabel="並び替え" onPress={() => setSortOpen(true)} style={s.round}><Ionicons name="swap-vertical" size={24} color={colors.text} /></Pressable>}{tab === "home" && !feature && onLogout && <Pressable accessibilityRole="button" accessibilityLabel="ログアウト" onPress={onLogout} style={s.round}><Ionicons name="log-out-outline" size={24} color={colors.text} /></Pressable>}</View>
      </View>
      {offline && <View style={s.offline}><Text style={s.offlineText}>【圏外です】保存済みの在庫を表示しています</Text>
        {snapshot && <Text style={s.timestamp}>最終取得 {new Date(snapshot.fetchedAt).toLocaleString("ja-JP")}</Text>}
      </View>}
      {selected?.mergedIntoInventoryId && <View style={s.offline}><Text>この在庫は出庫先の商品に合算済みです。</Text><Pressable accessibilityRole="button" onPress={()=>{if(ports.loadDetail)void ports.loadDetail(selected.mergedIntoInventoryId!).then(item=>openItem(item,true)).catch(()=>setError("合算先の商品を取得できませんでした。"));}}><Text style={s.blue}>合算先の商品を開く</Text></Pressable></View>}
      {error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
      {error && selected && !detailLoading && <Pressable accessibilityRole="button" onPress={() => { void openItem(selected); }} style={{padding:14}}><Text style={{color:colors.blue}}>商品詳細を再読み込み</Text></Pressable>}
      {feature ? <View style={s.pending}><Text style={s.pendingTitle}>{feature}</Text><Text style={s.pendingText}>この操作は実装中です。実在庫への変更は行いません。</Text></View> : selected ? <ScrollView contentContainerStyle={s.detail}>
        <View style={{flexDirection:"row",flexWrap:"wrap",gap:4}}>{splitCategoryNames(selected.category).map(c=><Text key={c} style={s.tag}>{c}</Text>)}</View><Text style={s.itemTitle}>{selected.name}</Text>
        <View style={s.hero}><ProductImage item={selected} large cache={ports.listPhotoCache} onPress={()=>setPhotoPreview(selected)}/><View style={s.heroFacts}>
          <View style={s.heroFact}><Text style={s.label}>数量</Text><Text style={s.heroQuantity}>{selected.quantityUnset?"—":selected.quantity}<Text style={s.unit}> {selected.unit}</Text></Text></View>
          <View style={s.heroFact}><Text style={s.label}>保管場所</Text><Text style={s.location}>{selected.location || "未設定"}</Text></View>
        </View></View>
        {[["在庫ID", selected.displayId ?? selected.sku], ["管理番号", selected.sku], ["物品名", selected.name], ["カテゴリ", selected.category], ["ページ作成日", selected.createdAt?new Date(selected.createdAt).toLocaleString("ja-JP"):""], ["最終更新日時", new Date(selected.listUpdatedAt??selected.updatedAt).toLocaleString("ja-JP")], ["備考", selected.note], ["QRコード・バーコード", selected.barcode], ["販売予定価格", selected.plannedSalePrice === null ? "" : `${selected.plannedSalePrice.toLocaleString()}円`]].map(([label, value]) => <DetailFact key={label} label={label!} value={value} multiline={label === "備考"} />)}
        <InventoryPhotos item={selected} onRetry={ports.loadPhotos ? retryPhotos : undefined} />
        {detailLoading && <ActivityIndicator accessibilityLabel="商品詳細を読み込み中" color={colors.blue} />}
        {!!selected.zaicoOriginalValues?.length&&<View><Text style={s.label}>ZAICOの元の値</Text>{selected.zaicoOriginalValues.map((value,index)=><DetailFact key={index} label={value.name} value={value.value}/>)}</View>}
        {selected.detailLoadedAt && visibleDetailFields(features).map((field, index, fields) => <View key={field.key}>
          {(index === 0 || fields[index - 1].section !== field.section) && <Text style={s.detailHeading}>{field.section}</Text>}
          <DetailFact label={field.label} value={selected.details?.[field.key]} multiline={field.kind === "multiline"} />
        </View>)}
        {!writesEnabled && <Text style={s.homeSub}>このアプリでは現在、在庫の閲覧のみ利用できます。</Text>}
        {ports.quantityPlanning && (!ports.loadDetail || selected.detailLoadedAt) && <NativeQuantityPlanningPanel
          key={selected.id} id={selected.id} version={selected.updatedAt} ports={ports.quantityPlanning}
          canWrite={writesEnabled && !selected.mergedIntoInventoryId} enabled={!offline && !detailLoading}
          newOperationId={ports.newMutationId} image={<ProductImage item={selected} cache={ports.listPhotoCache} />}
          onEdit={writesEnabled && !selected.mergedIntoInventoryId ? () => setEditor(new InventoryEditor(selected, ports)) : undefined}
          onSettings={openQuantitySettings} />}
      </ScrollView> : tab === "home" ? <HomeScreen onOffice={ports.openOffice?()=>{void ports.openOffice?.().catch(()=>Alert.alert('AIオフィスを開けませんでした','通信状態を確認してください。'))}:undefined} onSaleManagement={canIssueDocuments?()=>openSaleOperation("purchases"):undefined} onInvoice={canIssueDocuments?()=>openSaleOperation("invoice"):undefined} onMarkdown={features.ecListing&&ports.markdown?()=>setMarkdownOpen(true):undefined} onWholesale={features.ecListing&&ports.wholesale?()=>setWholesaleOpen(true):undefined} onProcurement={procurementAvailable?()=>setProcurementOpen(true):undefined} onPartnerCatalog={canManagePartnerCatalog&&ports.partnerCatalog?()=>setPartnerCatalogOpen(true):undefined} onMessages={()=>setMessagesOpen(true)} onPriceEntry={()=>setPriceEntryOpen(true)} offline={offline} creating={creating} writesEnabled={writesEnabled} onInventory={()=>setTab("inventory")} onCreate={()=>{void startCreate();}} onScan={()=>setScanSearch(true)} /> : tab === "inventory" ? <View style={s.list}>
        <PullToRefreshList contentOffset={{x:0,y:listOffset.current}} onPositionChange={offset=>{listOffset.current=offset;}} scrollEventThrottle={100} keyboardShouldPersistTaps="handled" ListHeaderComponent={<View style={s.listHeader}>
        <View style={s.search}><Ionicons name="search" size={24} color={colors.text} /><InventoryQueryInput value={query} onChange={changeQuery} onSubmit={submitSearch}/>{query !== "" && <Pressable accessibilityRole="button" accessibilityLabel="検索をクリア" onPress={() => changeQuery("")}><Ionicons name="close-circle" size={22} color={colors.muted} /></Pressable>}</View>
        <View style={s.filterRow}><Pressable accessibilityRole="button" accessibilityLabel="カテゴリで絞り込む" onPress={openCategoryPicker} style={s.category}><Ionicons name="pricetag-outline" size={21} color={colors.text} /><Text numberOfLines={1} style={[s.categoryText,{maxWidth:130}]}>{categoryLabel}</Text><Ionicons name="chevron-down" size={16} color={colors.muted} /></Pressable><View style={{flexDirection:"row",gap:8}}><Pressable accessibilityRole="button" onPress={submitSearch} style={s.advancedButton}><Text style={s.blue}>検索</Text></Pressable><Pressable accessibilityRole="button" onPress={()=>setSearchOpen(true)} style={s.advancedButton}><Text style={s.blue}>詳細検索{advanced.conditions.length ? `（${advanced.conditions.length}）` : ""}</Text></Pressable></View></View>
        {(query||categoryIds.length>0||advanced.conditions.length>0)&&<Pressable accessibilityRole="button" onPress={()=>{listOffset.current=0;setQuery("");setCategoryIds([]);setAdvanced({combinator:"AND",conditions:[]});}} style={{alignSelf:"flex-end",minHeight:40,justifyContent:"center"}}><Text style={s.blue}>検索条件をすべて解除</Text></Pressable>}
        <View style={s.selectionHeading}>
            <Text style={s.scope}>{selecting?'商品を選んで操作してください':'商品写真をタップすると拡大できます'}</Text>
            {writesEnabled&&<Pressable accessibilityRole="button" accessibilityLabel={selecting?'選択を終了':'商品を選択'} disabled={offline} onPress={()=>{setSelecting(value=>!value);setEditIds(new Set());}} style={s.selectButton}><Ionicons name={selecting?'close-outline':'checkbox-outline'} size={18} color={colors.text}/><Text style={s.selectText}>{selecting?'キャンセル':'選択'}</Text></Pressable>}
          </View>
          {selecting&&<View style={s.selectionHeading}><Pressable accessibilityRole="checkbox" accessibilityLabel="表示中の商品を選択" aria-checked={rows.length>0&&rows.every(row=>editIds.has(row.id))} accessibilityState={{checked:rows.length>0&&rows.every(row=>editIds.has(row.id))}} onPress={()=>setEditIds(current=>{const all=rows.every(row=>current.has(row.id));const next=new Set(current);for(const row of rows){if(all)next.delete(row.id);else if(next.size<MAX_EDIT_SELECTION)next.add(row.id);}return next;})} style={s.selectButton}><Ionicons name={rows.length>0&&rows.every(row=>editIds.has(row.id))?'checkbox':'square-outline'} size={22} color={colors.text}/><Text style={s.selectText}>表示中の{rows.length}件</Text></Pressable><Text style={s.selectText}>{editIds.size}件選択</Text></View>}<View style={s.summaryRow}><Text style={s.result}>{serverResults && total!==null ? total.toLocaleString() : rows.length.toLocaleString()}件{serverResults&&total===null&&hasMore?" 読込済み":""}・数量合計 {(serverResults && totalQuantity!==null ? totalQuantity : rows.reduce((sum,item)=>sum+item.quantity,0)).toLocaleString()}{serverResults&&totalQuantity===null&&hasMore?"（表示分）":""}</Text></View>
        <Text style={s.scope}>{loading ? "読み込み中…" : serverResults ? `${searchFields.find(field=>field.key===sort.field)?.label ?? "更新日"}・${sort.direction === "asc" ? "昇順" : "降順"}` : "読み込み済みの在庫のみ（未取得の詳細は対象外）"}{catalogSyncing?' ・最新情報を確認中':''}</Text>
        {catalogWarning&&<Text style={s.scope}>{catalogWarning}</Text>}
        {photoWarning&&<Text style={s.scope}>{photoWarning}</Text>}
        </View>} data={rows} keyExtractor={(item) => item.id} refreshing={loading} onRefresh={() => refresh(false,true)}
          initialNumToRender={10} maxToRenderPerBatch={8} windowSize={5} onViewableItemsChanged={viewableChanged} viewabilityConfig={viewabilityConfig}
          ListFooterComponent={!offline && hasMore ? <Pressable accessibilityRole="button" disabled={loading} onPress={() => { void refresh(true); }} style={s.pickerChoice}><Text style={s.blue}>{loading ? "読み込み中…" : "続きを読み込む"}</Text></Pressable> : undefined}
          contentContainerStyle={s.listContent} ListEmptyComponent={loading ? <ActivityIndicator color={colors.blue} /> : <Text style={s.empty}>{offline ? "この端末に保存済みの在庫がありません。通信が戻ったら読み込んでください。" : "該当する在庫がありません。"}</Text>}
          renderItem={({ item }) => <View style={[s.row,selecting&&editIds.has(item.id)&&s.selectedRow]}>
            {selecting&&<Pressable accessibilityRole="checkbox" accessibilityLabel={`${item.name}を選択`} aria-checked={editIds.has(item.id)} accessibilityState={{checked:editIds.has(item.id)}} onPress={()=>toggleEditId(item.id)} style={s.rowCheck}><Ionicons name={editIds.has(item.id)?"checkbox":"square-outline"} size={24} color={colors.text}/></Pressable>}
            <ProductImage item={item} cache={ports.listPhotoCache} onPress={()=>setPhotoPreview(item)}/>
            <Pressable accessibilityRole="button" accessibilityLabel={`${item.name}、数量${item.quantityUnset?"未入力":item.quantity}`} onPressIn={() => {if(!offline&&!selecting)ports.prepareDetail?.(item.id,item.updatedAt);}} onPress={() => {if(selecting)toggleEditId(item.id);else void openItem(item);}} style={s.rowDetails}>
            <View style={s.rowMain}><View style={{flexDirection:"row",flexWrap:"wrap",gap:4}}>{splitCategoryNames(item.category).map(c=><Text key={c} style={s.tag}>{c}</Text>)}</View><Text style={s.rowName} numberOfLines={2}>{item.name}</Text></View>
            <View style={[s.rowRight,selecting&&{width:46}]}><View style={s.quantityBox}><Text style={s.quantity}>{item.quantityUnset?"—":item.quantity}</Text></View><Text numberOfLines={1} style={s.rowLocation}>● {item.location || "未設定"}</Text></View>
            </Pressable>
          </View>} />
      </View> : tab === "outbound" ? <OutboundEntry offline={offline}/> : tab === "sales" && ports.loadSales ? <ManagementScreen resetKey={managementResetKey} onSelectAnalysis={tab=>{changeAnalysis({tab,slice:null});setAnalysisNavigationRevision(value=>value+1);}} loadFinance={ports.loadFinance} offline={offline}><SalesScreen navigationRevision={analysisNavigationRevision} openTurnoverDetails={ports.openTurnoverDetails} loadTurnover={features.sales?ports.loadTurnover:undefined} recalculateSales={ports.recalculateSales} monthlyGoals={ports.monthlyGoals} loadInventoryValue={ports.loadInventoryValue} analysis={ports.analysis} today={ports.analysisToday} analysisState={salesState} onAnalysisChange={changeAnalysis}
        renderSaleOperation={ports.renderSaleOperation} legacyMonth={legacyMonth} onLegacyMonthChange={setLegacyMonth} canIssueDocuments={canIssueDocuments} load={ports.loadSales} offline={offline}
        onOpen={id=>{
          if (!ports.loadDetail) return;
          const attempt = ++detailGeneration.current;
          void ports.loadDetail(id).then(item=>{
            if (attempt !== detailGeneration.current) return;
            salesDetail.current = true;
            setTab("inventory");
            void openItem(item,true);
          }).catch(()=>{if(attempt === detailGeneration.current)setError("商品を取得できませんでした。");});
        }}/></ManagementScreen> : <View style={s.pending}><Text style={s.pendingText}>売上を取得できませんでした。</Text></View>}
      {tab==='inventory'&&!selected&&selecting&&<View style={s.selectionActions}>
        <View style={s.selectionHeading}><Text style={s.selectText}>{editIds.size}件選択中</Text><Pressable accessibilityRole="button" accessibilityLabel="選択解除" onPress={()=>setEditIds(new Set())}><Text style={s.selectText}>解除</Text></Pressable></View>
        <View style={{flexDirection:'row',gap:8}}>{([{mode:'edit',label:'編集',icon:'create-outline'},{mode:'undo',label:'戻る',icon:'arrow-undo-outline'},{mode:'redo',label:'進む',icon:'arrow-redo-outline'},{mode:'history',label:'履歴',icon:'time-outline'}] as const).map(action=><Pressable key={action.mode} accessibilityRole="button" accessibilityLabel={'選択商品の'+action.label} disabled={!editIds.size||offline} onPress={()=>openSelection(action.mode)} style={[action.mode==='edit'?s.primaryAction:s.secondaryAction,(!editIds.size||offline)&&{opacity:.4}]}><Ionicons name={action.icon} size={18} color={action.mode==='edit'?'white':colors.text}/><Text style={action.mode==='edit'?s.editLabel:s.selectText}>{action.label}</Text></Pressable>)}</View>
      </View>}
      {selected&&!selected.mergedIntoInventoryId&&writesEnabled&&<View style={s.detailActions}>
      {selected && !selected.mergedIntoInventoryId && writesEnabled && ports.split && <Pressable accessibilityRole="button" accessibilityLabel="在庫分け" disabled={offline||detailLoading||!selected.detailLoadedAt||selected.quantity<1} onPress={()=>setSplitting(selected)} style={[s.secondaryAction,(offline||detailLoading||!selected.detailLoadedAt||selected.quantity<1)&&{opacity:.4}]}><Text style={s.selectText}>{'在庫分け'}</Text></Pressable>}
      {selected && !selected.mergedIntoInventoryId && writesEnabled && canSellInventory && ports.sell && features.sales && features.ecListing && <Pressable accessibilityRole="button" accessibilityLabel="売却" disabled={offline || detailLoading || !selected.detailLoadedAt || selected.quantity<1 || splitCategoryNames(selected.category).includes('売り切れ')} onPress={()=>setSelling(selected)} style={[s.secondaryAction,(offline||detailLoading||!selected.detailLoadedAt||selected.quantity<1||splitCategoryNames(selected.category).includes('売り切れ'))&&{opacity:.4}]}><Text style={s.selectText}>売却</Text></Pressable>}
      {selected && !selected.mergedIntoInventoryId && writesEnabled && <Pressable accessibilityRole="button" accessibilityLabel="編集" disabled={detailLoading || (!!ports.loadDetail && !selected.detailLoadedAt)} onPress={() => setEditor(new InventoryEditor(selected, ports))} style={[s.primaryAction, (detailLoading || (!!ports.loadDetail && !selected.detailLoadedAt)) && { opacity: .4 }]}><Ionicons name="create-outline" size={21} color="white" /><Text style={s.editLabel}>編集</Text></Pressable>}
      </View>}
      <View style={s.tabBar}>{visibleTabs.map((item) => <Pressable accessibilityRole="tab" accessibilityLabel={item.label} accessibilityState={{ selected: tab === item.key }} key={item.key} onPress={() => { detailGeneration.current++; salesDetail.current=false; setDetailLoading(false); setSelected(null); setFeature(null); if(item.key==="sales")setManagementResetKey(value=>value+1);setTab(item.key); }} style={[s.tab, tab === item.key && s.activeTab]}><Ionicons name={item.icon} size={22} color={tab === item.key ? colors.turquoise : colors.orange} /><Text style={[s.tabLabel, tab === item.key && s.activeLabel]}>{item.label}</Text></Pressable>)}</View>
    </DetailSwipeBack>}
    {photoPreview&&<InventoryPhotoPreview key={photoPreview.id} item={photoPreview} offline={offline} cache={ports.listPhotoCache} loadPhotos={ports.loadPhotos} loadDetail={ports.loadDetail} onClose={()=>setPhotoPreview(null)}/>}
    <Modal visible={!!deleteTarget} transparent animationType="fade" onRequestClose={()=>{if(!deleteBusy.current)setDeleteTarget(null);}}>
      <View style={s.deleteShade}><View accessibilityViewIsModal style={s.deleteDialog}>
        <Ionicons name="trash-outline" size={30} color={colors.danger}/><Text style={s.deleteTitle}>この商品を本当に削除しますか？</Text>
        <Text numberOfLines={5} style={s.deleteName}>{deleteTarget?.name}</Text>
        <Text style={s.deleteNote}>自社システムの在庫から削除されます。この操作は取り消せません。</Text>
        {deleteError && <Text accessibilityRole="alert" style={s.error}>{deleteError}</Text>}
        <View style={s.deleteButtons}><Pressable accessibilityRole="button" disabled={deleting} onPress={()=>setDeleteTarget(null)} style={s.deleteCancel}><Text style={s.blue}>キャンセル</Text></Pressable>
        <Pressable accessibilityRole="button" disabled={deleting} onPress={()=>{void confirmDelete();}} style={[s.deleteConfirm,deleting&&{opacity:.5}]}><Text style={s.white}>{deleting?"削除中…":"削除する"}</Text></Pressable></View>
      </View></View>
    </Modal>
    {scanSearch&&<BarcodeScanner onClose={()=>setScanSearch(false)} onRead={value=>{setScanSearch(false);setQuery("");setCategoryIds([]);setAdvanced({combinator:"AND",conditions:[{id:"barcode-scan",field:"barcode",operator:"equals",value}]});setSelected(null);setTab("inventory");}}/>}
    {sortOpen&&<InventorySortSheet value={sort} fields={searchFields} onClose={()=>setSortOpen(false)} onApply={applySort}/>}
    {categoryPicker&&<MultiChoiceSheet title="カテゴリで絞り込む" hint="複数選べます。選んだカテゴリのどれかが付いた商品を表示します。" options={categoryChoices} quickValues={quickCategoryValues(categoryChoices)} loading={categoryLoading} error={categoryError} onRetry={()=>void reloadFilterCategories()} value={categoryIds} onClose={()=>setCategoryPicker(false)} onApply={values=>{listOffset.current=0;setCategoryIds(values);setCategoryPicker(false);submitSearch();}} applyLabel="絞り込む"/>}
  </SafeAreaView>;
}

function ProductImage({ item, large,cache,onPress }: { item: InventoryItem; large?: boolean;cache?:ListPhotoCache;onPress?:()=>void }) {
  const style = large ? s.largeImage : s.thumbnail;
  const pictureStyle = onPress ? s.imageFill : style;
  const uri=useListPhoto(cache,item);
  const picture=uri ? <Image source={{ uri }} style={pictureStyle} contentFit="cover" cachePolicy={uri.startsWith('blob:')?'none':'memory-disk'} accessibilityLabel={item.name} /> : <View style={[pictureStyle, s.placeholder]}><Ionicons name="cube-outline" size={large ? 60 : 28} color="#C8BDAA" /></View>;
  return onPress?<Pressable accessibilityRole="button" accessibilityLabel={`${item.name}の写真を拡大`} onPress={onPress} style={[style,{flexShrink:0}]}>{picture}</Pressable>:picture;
}

function DetailFact({ label, value, multiline = false }: { label: string; value?: string; multiline?: boolean }) {
  return <View style={[s.fact, multiline && s.factMultiline]}>
    <Text style={[s.factLabel, multiline && s.factLabelFull]}>{label}</Text>
    <Text style={[s.factValue, multiline && s.factValueFull]}>{value || "—"}</Text>
  </View>;
}

const s = StyleSheet.create({
  imageFill:{width:'100%',height:'100%',borderRadius:5},
  rowDetails:{flex:1,minWidth:0,flexDirection:"row",gap:9,alignItems:"flex-start",minHeight:64},
  deleteShade:{flex:1,backgroundColor:"#00000066",justifyContent:"center",padding:24},deleteDialog:{backgroundColor:"white",borderRadius:22,padding:22,gap:16},deleteTitle:{fontSize:18,fontWeight:"700",lineHeight:27,color:colors.text},deleteName:{fontSize:16,lineHeight:24,color:colors.text},deleteNote:{fontSize:13,lineHeight:21,color:colors.muted},deleteButtons:{flexDirection:"row",gap:12,marginTop:8},deleteCancel:{flex:1,minHeight:48,alignItems:"center",justifyContent:"center"},deleteConfirm:{flex:1,minHeight:48,alignItems:"center",justifyContent:"center",backgroundColor:colors.danger,borderRadius:12},
  advancedButton:{borderWidth:1.5,borderColor:colors.blue,borderRadius:10,padding:11},summaryRow:{flexDirection:"row",alignItems:"center",justifyContent:"flex-end",marginTop:3},
  backgroundNotice:{padding:12,backgroundColor:'#EAF3EF',minHeight:44},
  selectionHeading:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},
  selectButton:{minHeight:44,flexDirection:'row',alignItems:'center',gap:6,paddingHorizontal:6},selectText:{fontSize:13,fontWeight:'600',color:colors.text},
  selectedRow:{backgroundColor:'#EAF3EF'},rowCheck:{width:28,minHeight:64,justifyContent:'center'},
  selectionActions:{backgroundColor:'white',borderTopWidth:1,borderColor:colors.border,paddingHorizontal:16,paddingVertical:10,gap:8},
  detailActions:{backgroundColor:'white',borderTopWidth:1,borderColor:colors.border,paddingHorizontal:16,paddingVertical:10,flexDirection:'row',gap:10},
  primaryAction:{flex:1,minHeight:44,borderRadius:10,backgroundColor:'#294944',flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5},
  secondaryAction:{flex:1,minHeight:44,borderRadius:10,borderWidth:1,borderColor:colors.border,backgroundColor:'white',flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5},
  detailHeading: { fontSize: 16, lineHeight: 22, fontWeight: "600", color: colors.text, paddingTop: 16, paddingBottom: 10 },
  accountPreview: { backgroundColor: "#344146", paddingHorizontal: 12, paddingVertical: 8, flexDirection: "row", justifyContent: "space-between" },
  safe: { flex: 1, backgroundColor: colors.cream }, preview: { backgroundColor: "#252D31", paddingVertical: 7, paddingHorizontal: 12, flexDirection: "row", justifyContent: "space-between", gap: 8 }, previewText: { color: "white", fontSize: 10, flex: 1 }, previewLink: { color: "#9FE4EB", fontSize: 11 },
  header: { height: 52, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, headerSide: { width: 44 }, title: { color: colors.text, fontSize: 16, fontWeight: "600" }, round: { width: 44, height: 44, backgroundColor: "#FFF9ED", borderRadius: 23, alignItems: "center", justifyContent: "center" },
  offline: { backgroundColor: "#FFF7C8", paddingHorizontal: 16, paddingVertical: 9 }, offlineText: { color: "#6E5108", fontSize: 13 }, timestamp: { color: "#776C45", fontSize: 11, marginTop: 3 }, error: { color: colors.danger, fontSize: 13, padding: 12, backgroundColor: "#FFF3EF" },
  homeSub: { fontSize: 13, lineHeight: 22, color: colors.muted, marginTop: 6 },
  list: { flex: 1, backgroundColor: "white" }, listHeader: { paddingTop: 10 }, search: { flexDirection: "row", alignItems: "center", paddingHorizontal: 13, gap: 10, borderWidth: 1, borderColor: "#AFB4AF", borderRadius: 12, minHeight: 48 }, searchInput: { flex: 1, fontSize: 16, paddingVertical: 11, minWidth: 0, color: colors.text }, filterRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 }, category: { flexDirection: "row", gap: 9, alignItems: "center", minHeight: 44 }, categoryText: { fontSize: 16, color: colors.text }, result: { fontSize: 16, color: colors.text }, scope: { color: colors.muted, fontSize: 11, textAlign: "right", marginBottom: 4 },
  listContent: { paddingHorizontal: 16, paddingBottom: 20 }, row: { flexDirection: "row", gap: 9, paddingVertical: 10, borderBottomWidth: 1, borderColor: colors.border, alignItems: "flex-start" }, thumbnail: { width: 64, height: 64, borderRadius: 5 }, placeholder: { backgroundColor: "#F1ECE4", justifyContent: "center", alignItems: "center" }, rowMain: { flex: 1, minWidth: 0 }, tag: { color: colors.muted, fontSize: 11, backgroundColor: "#EFEFED", alignSelf: "flex-start", paddingHorizontal: 4, paddingVertical: 2 }, rowName: { fontSize: 15, fontWeight: "600", lineHeight: 21, color: colors.text, marginTop: 3 }, rowRight: { width: 72 }, quantityBox: { height: 48, borderWidth: 1, borderColor: colors.border, backgroundColor: "#F0F0EF", borderRadius: 8, alignItems: "center", justifyContent: "center" }, quantity: { fontSize: 23, color: colors.text, fontWeight: "700" }, rowLocation: { fontSize: 10, color: colors.muted, marginTop: 5 }, empty: { padding: 25, color: colors.muted, lineHeight: 23, textAlign: "center" },
  detail: { backgroundColor: "white", paddingHorizontal: 16, paddingTop: 10, flexGrow: 1, paddingBottom: 20 },
  itemTitle: { fontSize: 16, lineHeight: 20, color: colors.text, fontWeight: "700", marginTop: 4 },
  hero: { flexDirection: "row", marginVertical: 12, gap: 10 }, largeImage: { width: "36%", maxWidth: 130, aspectRatio: 1, borderRadius: 5 },
  heroFacts: { flex: 1, minWidth: 0, gap: 10 }, heroFact: { flexDirection: "row", alignItems: "flex-start", gap: 6 }, label: { color: colors.muted, fontSize: 12, lineHeight: 22, width: 52 },
  heroQuantity: { flex: 1, fontSize: 20, lineHeight: 24, textAlign: "right", fontWeight: "700", color: colors.text }, unit: { fontSize: 12, fontWeight: "400" }, location: { flex: 1, fontSize: 16, lineHeight: 21, textAlign: "right", fontWeight: "600", color: colors.text },
  fact: { borderTopWidth: 1, borderColor: colors.border, minHeight: 40, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 10 },
  factLabel: { color: colors.muted, fontSize: 11, lineHeight: 15, width: "42%" }, factValue: { flex: 1, minWidth: 0, color: colors.text, fontSize: 14, lineHeight: 19 },
  factMultiline: { flexDirection: "column", alignItems: "stretch", gap: 6 }, factLabelFull: { width: "100%" }, factValueFull: { flex: 0 },
  edit: { backgroundColor: colors.blue, borderRadius: 28, width: 56, minHeight: 56, alignItems: "center", justifyContent: "center", gap: 2, padding: 8 }, editLabel: { color: "white", fontSize: 12, lineHeight: 16 }, white: { color: "white", fontSize: 17 },
  pending: { flex: 1, backgroundColor: "white", padding: 35, alignItems: "center", justifyContent: "center", gap: 18 }, pendingTitle: { fontSize: 23, color: colors.text, fontWeight: "700" }, pendingText: { fontSize: 15, color: colors.muted, lineHeight: 24, textAlign: "center" },
  tabBar: { flexDirection: "row", backgroundColor: "#FFFCF4", margin: 8, padding: 4, borderRadius: 32 }, tab: { flex: 1, minHeight: 52, gap: 2, alignItems: "center", justifyContent: "center", paddingVertical: 6, borderRadius: 26 }, activeTab: { backgroundColor: colors.selection }, tabLabel: { fontSize: 11, lineHeight: 14, color: colors.text }, activeLabel: { color: "#36848B", fontWeight: "600" },
  shade: { flex: 1, backgroundColor: "#00000055", justifyContent: "flex-end" }, picker: { backgroundColor: "white", borderTopLeftRadius: 25, borderTopRightRadius: 25, padding: 24, paddingBottom: 35 }, pickerChoice: { paddingVertical: 19, alignItems: "center", borderBottomWidth: 1, borderColor: colors.border }, blue: { color: colors.blue, fontSize: 17 },
});
