import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';

// Execute the real screen at the native component boundary. Host components remain
// identifiable React elements, so empty strings cannot be erased by a DOM renderer.
const source = ts.transpileModule(readFileSync(new URL('../src/ui/PartnerCatalogScreen.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
}).outputText;

let menuMode = 'menu';
const nativeHosts = { Image: 'Image', Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', TextInput: 'TextInput', View: 'View', StyleSheet: { create: (styles: unknown) => styles } };
const reactHooks = { __esModule: true, default: React, useMemo: (factory: () => unknown) => factory(), useState: (initial: unknown) => {
  return initial === 'menu' ? [menuMode, (value: string) => { menuMode = value; }] : [initial, () => {}];
}, useEffect: () => {} };
const pdfModule = { exports: {} as { WholesalePdfScreen: (props: unknown) => React.ReactElement } };
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/ui/WholesalePdfScreen.tsx', import.meta.url), 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText, {
  exports: pdfModule.exports, require(name:string) {if(name==='react')return reactHooks;if(name==='react-native')return nativeHosts;throw Error(`Unexpected PDF screen dependency: ${name}`);},
});
const screenModule = { exports: {} as { PartnerCatalogScreen: (props: unknown) => React.ReactElement } };
vm.runInNewContext(source, {
  exports: screenModule.exports,
  require(name: string) {
    if (name === 'react') return reactHooks;
    if (name === 'react-native') return nativeHosts;
    if (name === './WholesalePdfScreen') return pdfModule.exports;
    throw Error(`Unexpected screen dependency: ${name}`);
  },
});


const pdf = { load: async () => ({items: []}), export: async () => {} };
const props = {ports:{wholesaleList:pdf},offline:false,onClose:()=>{}};
type Props = {children?: React.ReactNode; onPress?:()=>void; scope?:string; ports?:unknown; onClose?:()=>void};
function elements(node:React.ReactNode):React.ReactElement<Props>[] {
 if (Array.isArray(node)) return node.flatMap(elements);
 if (!React.isValidElement<Props>(node)) return [];
 return [node,...elements(node.props.children)];
}
test('social sharing opens the two PDF scopes and returns to the menu',()=>{
 menuMode='menu';
 for(const [label,scope] of [['① 業者間リストをPDFにする',undefined],['② PDF作成','catalog']]) {
   const menu=screenModule.exports.PartnerCatalogScreen(props);
   assert.ok(!elements(menu).some(node=>node.props.children==='② 共有URLを管理'));
   const button=elements(menu).find(node=>node.props.onPress&&elements(node.props.children).some(child=>child.props.children===label));
   assert.ok(button);
   button.props.onPress?.();
   const page=screenModule.exports.PartnerCatalogScreen(props) as React.ReactElement<Props>;
   assert.equal(page.type,pdfModule.exports.WholesalePdfScreen);
   assert.equal(page.props.ports,pdf);
   assert.equal(page.props.scope,scope);
   page.props.onClose?.();
   assert.equal(menuMode,'menu');
 }
});
