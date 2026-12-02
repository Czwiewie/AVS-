import {STYLE_PROFILE_LIMIT,validateStyleProfileSnapshot,readStyleProfile,styleParameterKey,
    assertStyleProfileAvailable,applyBoundStyleParameters} from './style-profiles.js';

export function styleProfilesMarkup() {
    return `<details class="studio-card studio-stack" data-field="styleProfilesBox">
      <summary>画风与出图参数一起保存</summary>
      <label>已保存方案<select data-field="styleProfileChoice" data-lock></select></label>
      <label>方案名称<input data-field="styleProfileName" maxlength="60" data-lock placeholder="例如 · 清冷灵丝立绘"></label>
      <div class="studio-row">
        <button type="button" data-field="styleProfileSave" data-lock>保存当前为新方案</button>
        <button type="button" data-field="styleProfileUpdate" data-lock>更新所选方案</button>
        <button type="button" data-field="styleProfileApply" data-lock>应用方案</button>
        <button type="button" data-field="styleProfileCopy" data-lock>复制所选方案</button>
        <button type="button" data-field="styleProfileDelete" data-lock>删除方案</button>
      </div>
      <label class="studio-check"><input type="checkbox" data-field="styleProfileRemember" data-lock>这张角色卡记住所选方案</label>
      <div class="studio-row">
        <button type="button" data-field="styleBindParameters" data-lock>当前画风记住这些参数</button>
        <button type="button" data-field="styleUnbindParameters" data-lock>取消当前画风参数绑定</button>
      </div>
      <p class="studio-note">切换已绑定画风时会带上模型和出图参数，保留本次张数与种子。原始画师串、权重和格式不改动。</p>
      <p class="studio-note" data-field="styleProfileStatus" role="status"></p>
    </details>`;
}

export function createStyleProfilesView({host,field,settings,save,capture,onApply,cardKey,uniqueId,confirm,status=()=>{},busy=()=>false}) {
    const {Option}=host;
    let disposed=false,applying=false,revision=0,bindingSession,cardApplied='',pendingCard=false;
    const current=()=>settings();
    const list=()=>Array.isArray(current().styleProfiles)?current().styleProfiles:[];
    const selected=()=>list().find(row=>row.id===field('styleProfileChoice').value);
    const report=(message,level='info')=>{field('styleProfileStatus').textContent=message;status(message,level);};
    const take=()=>validateStyleProfileSnapshot(capture());
    const commit=()=>save();
    function refresh(preferred=current().activeStyleProfile) {
        if (disposed) return;
        const choices=list(),choice=choices.find(row=>row.id===preferred);
        field('styleProfileChoice').replaceChildren(new Option('请选择方案',''),...choices.map(row=>new Option(row.name,row.id)));
        field('styleProfileChoice').value=choice?.id ?? '';
        field('styleProfileName').value=choice?.name ?? '';
        const disabled=busy() || applying || !choice;
        for (const name of ['styleProfileUpdate','styleProfileApply','styleProfileCopy','styleProfileDelete']) field(name).disabled=disabled;
        const key=cardKey();
        field('styleProfileRemember').checked=!!key && !!choice && current().styleProfileByCard?.[key]===choice.id;
        field('styleProfileRemember').disabled=busy() || applying || !choice || !key;
        try {field('styleUnbindParameters').disabled=busy() || applying || !current().styleBindings?.[styleParameterKey(take())];}
        catch {field('styleUnbindParameters').disabled=true;}
    }
    async function perform(action) {
        if (disposed || busy() || applying) return;
        applying=true;
        try {await action();}
        catch(error) {if (!disposed) report(error.message,'warning');}
        finally {
            applying=false;
            if(!disposed) {refresh();if(pendingCard && !busy())await syncCard();}
        }
    }
    async function apply(snapshot,reason) {
        const value=assertStyleProfileAvailable(snapshot,current());
        await onApply(value,{reason});
    }
    function saveProfile(replace) {
        const existing=replace?selected():null;
        if (replace && !existing) throw Error('请先选择要更新的方案。');
        const name=field('styleProfileName').value.trim();
        if (!name) throw Error('请给画风方案起一个名字。');
        if (!existing && list().length>=STYLE_PROFILE_LIMIT) throw Error('最多保存 '+STYLE_PROFILE_LIMIT+' 个画风方案。');
        const entry=readStyleProfile({id:existing?.id ?? uniqueId(),name,snapshot:take()});
        current().styleProfiles=existing?list().map(row=>row.id===entry.id?entry:row):[...list(),entry];
        current().activeStyleProfile=entry.id;commit();
        cardApplied='';refresh(entry.id);
        report(existing?'已更新画风方案。':'已保存画风方案。');
    }
    async function syncCardSelection() {
        const token=++revision,key=cardKey(),id=current().styleProfileByCard?.[key];
        const profile=id?list().find(row=>row.id===id):null;
        if (id && !profile) {report('这张角色卡绑定的方案已不存在，请重新选择。','warning');return;}
        if (profile) {
            const stamp=key+'\n'+JSON.stringify(profile);
            if (stamp===cardApplied) return;
            const value=assertStyleProfileAvailable(profile.snapshot,current());
            if (!bindingSession) bindingSession={snapshot:take(),activeStyleProfile:current().activeStyleProfile ?? ''};
            if (token!==revision || key!==cardKey() || disposed) return;
            await apply(value,'card');
            if (token!==revision || key!==cardKey() || disposed) return;
            cardApplied=stamp;current().activeStyleProfile=profile.id;commit();refresh(profile.id);
            report('已使用本卡方案「'+profile.name+'」。');
        } else if (bindingSession) {
            const restore=bindingSession.snapshot,originalProfile=bindingSession.activeStyleProfile;
            assertStyleProfileAvailable(restore,current());
            if (token!==revision || key!==cardKey() || disposed) return;
            await apply(restore,'restore');
            if (token!==revision || key!==cardKey() || disposed) return;
            current().activeStyleProfile=list().some(row=>row.id===originalProfile)?originalProfile:'';
            commit();
            bindingSession=undefined;cardApplied='';refresh();report('已恢复进入绑定角色卡前的画风设置。');
        } else cardApplied='';
    }
    async function syncCard() {
        if(disposed)return;
        if(busy() || applying) {pendingCard=true;++revision;return;}
        applying=true;pendingCard=false;
        try {await syncCardSelection();}
        finally {
            applying=false;
            if(!disposed) {refresh();if(pendingCard && !busy())await syncCard();}
        }
    }
    async function selectionChanged() {
        if (disposed || busy() || applying) return;
        const snapshot=take(),bound=current().styleBindings?.[styleParameterKey(snapshot)];
        if (!bound) {refresh();return;}
        await perform(async()=>{
            await apply(applyBoundStyleParameters(snapshot,bound),'bound');
            report('已带上此画风保存的模型和参数。');
        });
    }
    function bind() {
        field('styleProfileChoice').onchange=()=>{current().activeStyleProfile=field('styleProfileChoice').value;commit();refresh();};
        field('styleProfileSave').onclick=()=>perform(()=>saveProfile(false));
        field('styleProfileUpdate').onclick=()=>perform(()=>saveProfile(true));
        field('styleProfileApply').onclick=()=>perform(async()=>{
            const row=selected();if(!row)throw Error('请先选择方案。');
            await apply(row.snapshot,'manual');current().activeStyleProfile=row.id;commit();
            report('已应用「'+row.name+'」。');
        });
        field('styleProfileCopy').onclick=()=>perform(()=>{
            const row=selected();if(!row)throw Error('请先选择方案。');
            if(list().length>=STYLE_PROFILE_LIMIT)throw Error('画风方案数量已满。');
            const copy=readStyleProfile({...row,id:uniqueId(),name:(row.name+' · 副本').slice(0,60)});
            current().styleProfiles=[...list(),copy];current().activeStyleProfile=copy.id;commit();
            report('已复制方案。');
        });
        field('styleProfileDelete').onclick=()=>perform(async()=>{
            const row=selected();if(!row)return;
            if (!await confirm('删除画风方案「'+row.name+'」？原画师串和参考画风仍保留。',{title:'删除方案',accept:'删除',danger:true})) return;
            current().styleProfiles=list().filter(item=>item.id!==row.id);
            for (const [key,id] of Object.entries(current().styleProfileByCard ?? {})) if(id===row.id)delete current().styleProfileByCard[key];
            current().activeStyleProfile='';cardApplied='';commit();report('已删除方案。');
        });
        field('styleProfileRemember').onchange=()=>perform(()=>{
            const key=cardKey(),row=selected();if(!key || !row)throw Error('请打开角色卡并选择方案。');
            const map=current().styleProfileByCard ??= {};
            if(field('styleProfileRemember').checked)map[key]=row.id;else delete map[key];
            cardApplied='';commit();report(field('styleProfileRemember').checked?'本卡会自动使用所选方案。':'已取消本卡方案绑定。');
        });
        field('styleBindParameters').onclick=()=>perform(()=>{
            const snapshot=take(),key=styleParameterKey(snapshot),map=current().styleBindings ??= {};
            if (!Object.hasOwn(map,key) && Object.keys(map).length>=STYLE_PROFILE_LIMIT) throw Error('画风参数绑定数量已满。');
            map[key]=snapshot;commit();report('当前画风已记住模型和出图参数。');
        });
        field('styleUnbindParameters').onclick=()=>perform(()=>{
            if(current().styleBindings)delete current().styleBindings[styleParameterKey(take())];
            commit();report('已取消当前画风参数绑定。');
        });
        refresh();
    }
    return {bind,refresh,selectionChanged,syncCard:()=>syncCard().catch(error=>{if(!disposed)report(error.message,'warning');}),
        dispose(){disposed=true;++revision;bindingSession=undefined;}};
}
