import {markdownPorts} from '../runtime/service';
import {readFinance} from '../runtime/service';
import {wholesalePorts} from '../runtime/service';
import {WholesaleRejectedError} from '../domain/wholesale';
import {partnerCatalogPorts} from '../runtime/service';
import {ListPreferences} from '../domain/listPreferences';
import {readInventoryValue,readInventoryAnalysis,inventoryQuantityPlanning,monthlyGoalsPorts,recalculateSales,readTurnover} from '../runtime/service';
import { settingsPath } from "../../../lib/inventory/quantityPlanning/presentation";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { signIn, signOut, confirmSignIn, getCurrentUser } from "aws-amplify/auth";
import * as Network from "expo-network";
import * as Crypto from "expo-crypto";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Image } from "expo-image";
import { API_ORIGIN, clearLocalSession, configureMobileAuth, readInventory, readInventoryThumbnails, readInventoryDetail, readInventoryOptions, uploadInventoryPhoto, readSales, readMobileSession, saveInventory, mobileWritesEnabled, StaffSessionError, type MobileSession } from "../runtime/service";
import { RESTRICTED_FEATURES } from "../domain/access";
import { SnapshotStore } from "../domain/snapshot";
import { StaffApp, type StaffAppPorts } from "./StaffApp";
import { removeInventory, removeInventoryPhotoAsset } from "../runtime/service";
import {sellInventory,splitInventory,checkSplitBarcode,syncInventorySearchCatalog} from '../runtime/service';
import {CatalogStore} from '../domain/catalogStore';
import {catalogStorage} from '../runtime/catalogStorage';
import {createListPhotoCache} from '../runtime/listPhotoCache';
import { colors } from "./theme";
import { loginErrorMessage, loginUsername, requestedLoginMode, type LoginMode } from "../domain/login";
import type { InventorySearchInput } from "../domain/search";
import {DetailReadAhead} from '../domain/detailReadAhead';
import {readInventoryGallery} from '../runtime/service';
import {readFilterCategories} from '../runtime/service';
import { monitorBrowserErrors } from '../../../lib/systemErrors/client';
import { reportMobileSystemError, reportMobileRuntimeError } from '../runtime/service';
import { monitorNativeErrors, type NativeErrorUtils } from '../../../lib/systemErrors/native';

function connected(state: Network.NetworkState) { return state.isConnected !== false && state.isInternetReachable !== false; }
const loginModeKey = `bello.login-mode.${API_ORIGIN}`;
export function LiveApp() {
  const requestedMode = useRef(requestedLoginMode(typeof window === "undefined" ? "" : window.location?.search ?? "")).current;
  const [loginMode, setLoginMode] = useState<LoginMode>(requestedMode ?? "account");
  const [userId, setUserId] = useState<string | null>(null);
  const [access, setAccess] = useState<MobileSession | null>(null);
  // Retain local editing capability while offline; every actual write is reauthorized by BELLO.
  const [canEdit, setCanEdit] = useState(false);
  const [offline, setOffline] = useState(false);
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [challenge, setChallenge] = useState<"password" | "code" | null>(null); const [answer, setAnswer] = useState("");
  const [message, setMessage] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    if (!access || offline) return;
    if (Platform.OS !== 'web') return monitorNativeErrors(reportMobileRuntimeError, (globalThis as typeof globalThis & { ErrorUtils?: NativeErrorUtils }).ErrorUtils);
    return monitorBrowserErrors(reportMobileSystemError, { observeFetch: false });
  }, [access, offline]);
  const setupBusy=useRef(false);
  const setup = async () => {
    if(setupBusy.current)return;setupBusy.current=true;
    setMessage(null); setReady(false); setAccess(null); setCanEdit(false);
    try {
      const [network,rememberedMode]=await Promise.all([Network.getNetworkStateAsync(),requestedMode??AsyncStorage.getItem(loginModeKey).catch(()=>null)]);
      const online = connected(network); setOffline(!online);
      await configureMobileAuth(online); if (!mounted.current) return;
      if (!mounted.current) return;
      setLoginMode(rememberedMode === "staff" ? "staff" : "account");
      if (requestedMode) void AsyncStorage.setItem(loginModeKey, requestedMode).catch(() => {});
      const user = await getCurrentUser().catch(() => null);
      if (user && mounted.current) {
        // Online restoration must revalidate staff authorization with the server.
        if (!online)throw new Error('通信できません。接続を回復してから再読み込みしてください。');
        const session = await readMobileSession(); setAccess(session); setCanEdit(session.role !== "VIEWER");
        setUserId(user.userId);
      }
      if(mounted.current)setReady(true);
    } catch (error) { if (mounted.current) setMessage(error instanceof Error ? error.message : "接続できませんでした。"); }
    finally {setupBusy.current=false;}
  };
  useEffect(() => {
    mounted.current = true; void setup();
    const subscription = Network.addNetworkStateListener(state => setOffline(!connected(state)));
    return () => { mounted.current = false; subscription.remove(); };
  }, []);
  // No permission cache is reused offline or across accounts. Revalidate on reconnection.
  useEffect(() => {
    let active = true;
    if (!userId || offline) { setAccess(null); return; }
    // Setup/sign-in already verified this account. Avoid a second identical request at startup.
    // Going offline clears access above, so reconnecting still revalidates it.
    if (access?.owner === userId) return;
    void readMobileSession().then(session => {
      if (active && session.owner === userId) { setAccess(session); setCanEdit(session.role !== "VIEWER"); }
    }).catch(() => { if (active) { setAccess(null); setCanEdit(false); } });
    return () => { active = false; };
  }, [userId, offline]);
  const ports = useMemo<StaffAppPorts | null>(() => {
    if (!userId) return null;
    const snapshot = new SnapshotStore(AsyncStorage, userId, API_ORIGIN);
    const searchCatalogStore=new CatalogStore(catalogStorage,userId,API_ORIGIN);
    const detailAhead = new DetailReadAhead(async id => {
      try { return await readInventoryDetail(id, true); }
      catch (error) { if (error instanceof StaffSessionError) await revoke(error.message); throw error; }
    });
    const loadThumbnails=async(ids:string[])=>{try{return await readInventoryThumbnails(ids);}catch(error){if(error instanceof StaffSessionError)await revoke(error.message);throw error;}};
    const listPhotoCache=createListPhotoCache(userId,loadThumbnails);
    const clearCaches=async()=>{detailAhead.clear();await Promise.all([snapshot.clearOnLogout(),searchCatalogStore.clearOnLogout(),listPhotoCache?.clearOnLogout()]);};
    const revoke=async(message:string)=>{
      // Hide business data immediately, even when browser storage is unavailable.
      setAccess(null);setCanEdit(false);setUserId(null);setMessage(message);
      await Promise.allSettled([clearCaches(),signOut(),clearLocalSession(),Image.clearDiskCache(),Image.clearMemoryCache()]);
    };
    const loadInventoryPage = async (input?: InventorySearchInput) => {
      try { return await readInventory(input); }
      catch (error) {
        // The paginated list must handle expired/revoked sessions too, not only the legacy loader.
        if (error instanceof StaffSessionError) {
          await revoke(error.message);
        }
        throw error;
      }
    };
    return {
    snapshot,searchCatalogStore,listPhotoCache,
    openOffice:async()=>{if(Platform.OS==='web'){window.location.assign('/inventory/messages');return}await Linking.openURL(API_ORIGIN+'/inventory/messages')},
    openTurnoverDetails:async()=>{await Linking.openURL(API_ORIGIN+"/inventory/sales?view=turnover");},
    openSaleOperation:async operation=>{await Linking.openURL(API_ORIGIN+(operation==='purchases'?'/inventory/sale-candidates':'/inventory/documents'));},
    openEcListings:async page=>{await Linking.openURL(API_ORIGIN+'/inventory/listings'+(page==='markdown'?'/markdown':''));},
    markdown:{...markdownPorts,newMutationId:()=>Crypto.randomUUID(),load:async()=>{try{return await markdownPorts.load();}catch(error){if(error instanceof StaffSessionError)await revoke(error.message);throw error;}},queue:async request=>{try{return await markdownPorts.queue(request);}catch(error){if(error instanceof StaffSessionError)await revoke(error.message);throw error;}},jobs:async()=>{try{return await markdownPorts.jobs();}catch(error){if(error instanceof StaffSessionError)await revoke(error.message);throw error;}},status:async id=>{try{return await markdownPorts.status(id);}catch(error){if(error instanceof StaffSessionError)await revoke(error.message);throw error;}}},
    wholesale:{...wholesalePorts,newMutationId:()=>Crypto.randomUUID(),load:async()=>{try{return await wholesalePorts.load();}catch(error){if(error instanceof StaffSessionError)await revoke(error.message);throw error;}},save:async request=>{try{return await wholesalePorts.save(request);}catch(error){if(error instanceof StaffSessionError){await revoke(error.message);throw new WholesaleRejectedError(error.message);}throw error;}}},
    partnerCatalog: {
      ...partnerCatalogPorts,
      list: async () => { try { return await partnerCatalogPorts.list(); } catch (error) { if (error instanceof StaffSessionError) await revoke(error.message); throw error; } },
      read: async id => { try { return await partnerCatalogPorts.read(id); } catch (error) { if (error instanceof StaffSessionError) await revoke(error.message); throw error; } },
      save: async (...args) => { try { return await partnerCatalogPorts.save(...args); } catch (error) { if (error instanceof StaffSessionError) await revoke(error.message); throw error; } },
    },
    listPreferences:new ListPreferences(AsyncStorage,userId,API_ORIGIN),
    online: async () => connected(await Network.getNetworkStateAsync()),
    loadInventory: async () => {
      try {
        const session = await readMobileSession();
        if (session.owner !== userId) throw new StaffSessionError("ログインが必要です。");
        setAccess(session);
        setCanEdit(session.role !== "VIEWER");
        return (await readInventory()).items;
      }
      catch (error) {
        setAccess(null);
        if (error instanceof StaffSessionError) {
          await revoke(error.message);
        }
        throw error;
      }
    },
    newMutationId: () => Crypto.randomUUID(),
    searchInventory: loadInventoryPage,
    syncSearchCatalog: async(hashes,fresh)=>{
      try{return await syncInventorySearchCatalog(hashes,fresh);}
      catch(error){
        if(error instanceof StaffSessionError){
          await revoke(error.message);
        }
        throw error;
      }
    },
    loadThumbnails,
    loadDetail: async id => {
      try { return await readInventoryDetail(id); }
      catch (error) { if (error instanceof StaffSessionError) await revoke(error.message); throw error; }
    },
    loadEditableDetail: (id,version) => detailAhead.read(id,version),
    loadPhotos: async id => {
      try { return await readInventoryGallery(id); }
      catch (error) { if (error instanceof StaffSessionError) await revoke(error.message); throw error; }
    },
    prepareDetail: (id,version) => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const connection = typeof navigator === 'undefined' ? undefined : (navigator as unknown as {connection?:{saveData?:boolean;effectiveType?:string}}).connection;
      if (connection?.saveData || ['slow-2g','2g'].includes(connection?.effectiveType ?? '')) return;
      detailAhead.prepare(id,version);
    },
    clearPreparedDetails: () => detailAhead.clear(),
    loadOptions: readInventoryOptions,
    loadCategories: readFilterCategories,
    uploadPhoto: uploadInventoryPhoto,
    loadSales: readSales,
    loadFinance:async()=>{try{return await readFinance(userId);}catch(error){if(error instanceof StaffSessionError)await revoke(error.message);throw error;}},
    recalculateSales,
    monthlyGoals: monthlyGoalsPorts,
    loadInventoryValue: readInventoryValue,
    analysis: readInventoryAnalysis,
    quantityPlanning: {
      read: async id => {
        try { return await inventoryQuantityPlanning.read(id); }
        catch (error) { if (error instanceof StaffSessionError) await revoke(error.message); throw error; }
      },
      calculate: async (id, conditions) => {
        try { return await inventoryQuantityPlanning.calculate(id, conditions); }
        catch (error) { if (error instanceof StaffSessionError) await revoke(error.message); throw error; }
      },
      save: async (id, request) => {
        try { return await inventoryQuantityPlanning.save(id, request); }
        catch (error) { if (error instanceof StaffSessionError) await revoke(error.message); throw error; }
      },
    },
    save: (...args) => {detailAhead.clear();return saveInventory(...args);},
    sell: (...args) => {detailAhead.clear();return sellInventory(...args);},
    split: (...args) => {detailAhead.clear();return splitInventory(...args);},
    checkBarcode: checkSplitBarcode,
    removeInventory: (...args) => {detailAhead.clear();return removeInventory(...args);},
    deletePhotoAsset: (...args) => {detailAhead.clear();return removeInventoryPhotoAsset(...args);},
  }; }, [userId]);

  const chooseLoginMode = (mode: LoginMode) => {
    if (busy) return;
    setLoginMode(mode); setPassword(""); setAnswer(""); setChallenge(null); setMessage(null);
    // Store only the chosen entrance, never a password or an authorization decision.
    void AsyncStorage.setItem(loginModeKey, mode).catch(() => setMessage("この端末にログイン方法を記憶できませんでした。ログインは続けられます。"));
  };
  const login = async () => {
    if (busy) return;
    setBusy(true); setMessage(null);
    try {
      if (!connected(await Network.getNetworkStateAsync())) { setMessage("【圏外です】"); return; }
      if (!challenge && ((loginMode === "account" && !email.trim()) || !password)) { setMessage(loginMode === "staff" ? "パスワードを入力してください。" : "ログインIDとパスワードを入力してください。"); return; }
      if (!challenge && password.length < 8) { setMessage("パスワードは8文字以上です。登録時のパスワードを入力してください。"); return; }
      if (!challenge) await signOut();
      const result = challenge ? await confirmSignIn({ challengeResponse: answer }) : await signIn({ username: loginUsername(loginMode, email), password });
      if (result.isSignedIn) {
        const session = await readMobileSession(); setAccess(session); setCanEdit(session.role !== "VIEWER");
        const user = await getCurrentUser(); setUserId(user.userId); setPassword(""); setAnswer(""); setChallenge(null);
      } else {
        const step = result.nextStep.signInStep;
        if (step === "CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED") setChallenge("password");
        else if (["CONFIRM_SIGN_IN_WITH_SMS_CODE", "CONFIRM_SIGN_IN_WITH_TOTP_CODE", "CONFIRM_SIGN_IN_WITH_EMAIL_CODE"].includes(step)) setChallenge("code");
        else setMessage("追加の本人確認が必要です。管理者にログイン方法を確認してください。");
      }
    } catch (error) { setMessage(error instanceof StaffSessionError ? error.message : loginErrorMessage(error, loginMode)); }
    finally { setBusy(false); }
  };
  const logout = async () => {
    setAccess(null);setCanEdit(false);setUserId(null);
    const results=await Promise.allSettled([ports?.snapshot.clearOnLogout(),ports?.searchCatalogStore?.clearOnLogout(),ports?.listPhotoCache?.clearOnLogout(),signOut(),clearLocalSession(),Image.clearDiskCache(),Image.clearMemoryCache()]);
    if(results.some(r=>r.status==='rejected'))setMessage("画面を閉じましたが、端末の保存情報を消去できない項目があります。ブラウザのサイトデータを消去してください。");
  };
  if (ports) return <StaffApp key={userId} ports={{...ports,
    loadFinance:!offline&&access?.owner===userId&&access.role==='ADMIN'?ports.loadFinance:undefined,
    loadTurnover:!offline&&access?.owner===userId&&access.role==="ADMIN"&&access.features.sales?readTurnover:undefined,
    recalculateSales:access?.owner===userId && ["ADMIN","EDITOR"].includes(access.role)?ports.recalculateSales:undefined}} offline={offline} onLogout={logout} inventoryOnly={access?.owner!==userId || access?.role==="VIEWER"} writesEnabled={canEdit && mobileWritesEnabled()}
    canManagePartnerCatalog={access?.owner===userId && access.role==="ADMIN"}
    partnerCatalogAccessRevoked={!!access && access.owner===userId && access.role!=="ADMIN"}
    canIssueDocuments={!offline && access?.owner===userId && access.role==="ADMIN"}
    canSellInventory={access?.owner===userId && access.role==="ADMIN"}
    features={!offline && access?.owner === userId ? access.features : RESTRICTED_FEATURES}
    openQuantitySettings={!offline && access?.owner === userId && access.role === "ADMIN"
      ? async () => { await Linking.openURL(API_ORIGIN + settingsPath); } : undefined} />;
  return <View style={s.root}><Image source={require("../../assets/bello-system-icon.png")} style={s.brand} contentFit="contain" accessibilityLabel="Bello SYSTEM"/>
    {message && <Text accessibilityRole="alert" style={s.error}>{message}</Text>}
    {!ready ? <Pressable accessibilityRole="button" onPress={setup} style={s.button}><Text style={s.white}>接続を確認する</Text></Pressable> : <>
      {challenge ? <><Text style={s.label}>{challenge === "password" ? "新しいパスワード" : "確認コード"}</Text><TextInput accessibilityLabel={challenge === "password" ? "新しいパスワード" : "確認コード"} style={s.input} value={answer} onChangeText={setAnswer} secureTextEntry={challenge === "password"} autoCapitalize="none" /></> : <>
        {loginMode === "account" && <><Text style={s.label}>ログインID</Text><TextInput accessibilityLabel="ログインID" placeholder="スタッフ または メールアドレス" style={s.input} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} autoComplete="username" /></>}
        <Text style={s.label}>パスワード</Text><TextInput accessibilityLabel="パスワード" style={s.input} value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" /></>}
      <Pressable accessibilityRole="button" disabled={busy} onPress={login} style={s.button}>{busy ? <ActivityIndicator color="white" /> : <Text style={s.white}>{challenge ? "確認する" : "ログイン"}</Text>}</Pressable>
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => chooseLoginMode(loginMode === "staff" ? "account" : "staff")} style={s.switchAccount}><Text style={s.switchText}>{loginMode === "staff" ? "別のアカウントでログイン" : "スタッフはこちら"}</Text></Pressable>
    </>}
  </View>;
}
const s = StyleSheet.create({ root: { flex: 1, justifyContent: "center", padding: 30, backgroundColor: "#F8F6F1" }, brand: { width: 112, height: 112, alignSelf: "center", borderRadius: 24, marginBottom: 30 }, label: { fontSize: 15, color: colors.muted, marginBottom: 8 }, input: { borderWidth: 1, borderColor: colors.border, backgroundColor: "white", borderRadius: 12, padding: 15, fontSize: 17, marginBottom: 20 }, button: { borderRadius: 16, backgroundColor: "#263D3C", padding: 17, alignItems: "center", marginTop: 10 }, white: { fontSize: 17, fontWeight: "600", color: "white" }, switchAccount: { minHeight: 44, justifyContent: "center", alignItems: "center", marginTop: 16 }, switchText: { fontSize: 14, color: "#526B63" }, error: { color: colors.danger, marginBottom: 20, lineHeight: 23 } });
