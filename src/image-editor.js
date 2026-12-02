import {inpaintSupport,editMaskPixels,originalEditPrompt} from './inpaint.js';

export function imageEditorMarkup() {
    return `<dialog class="studio-library-window studio-insert-window" data-field="editImageDialog" aria-labelledby="avs-edit-image-title">
      <header><h2 id="avs-edit-image-title">涂哪里，改哪里</h2><button type="button" data-field="editImageBack">返回</button></header>
      <div class="studio-stack" style="padding:14px;overflow:auto">
        <p class="studio-note">先涂选要修改的部位，再写修改要求。原图保留，修图结果另存一版；遮罩是引导，模型仍可能改变其它细节。</p>
        <p data-field="editImageLabel" class="studio-note"></p>
        <div style="position:relative;max-width:100%;align-self:center" data-field="editImageStage">
          <canvas data-field="editImageOriginal" style="display:block;width:100%;height:auto"></canvas>
          <canvas data-field="editImageMask" style="position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:crosshair" aria-label="用手指或鼠标涂选要修改的位置"></canvas>
        </div>
        <div class="studio-grid"><label>画笔<select data-field="editImageTool"><option value="draw">涂选</option><option value="erase">擦除</option></select></label>
          <label>笔刷大小<input type="range" min="8" max="160" value="40" data-field="editImageBrush"></label>
          <label>改动强度<input type="range" min="0.1" max="1" step="0.05" value="0.6" data-field="editImageStrength"></label>
          <button type="button" data-field="editImageClear">清空涂选</button></div>
        <label>涂选区域需要改成什么<textarea rows="3" maxlength="1200" data-field="editImageInstruction" placeholder="例如把耳饰改成通透的月白玉坠，保持原来的脸和画风"></textarea></label>
        <p class="studio-note" data-field="editImageStatus" role="status"></p>
        <button type="button" class="studio-primary" data-field="editImageMake">确认并生成新版本</button>
        <button type="button" data-field="editImageCancel" hidden>停止等待</button>
      </div></dialog>`;
}

function toBlob(canvas) {return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('无法导出修图画布。')),'image/png'));}
export function createImageEditor({host,field,busy=()=>false,run,connection,generateEdit,onResult,status=()=>{}}) {
    const {document,Image,URL}=host;
    let current,operating=false,version=0,disposed=false,pointer,last,activeController;
    const modal=()=>field('editImageDialog'),message=text=>{field('editImageStatus').textContent=text;};
    const controls=['editImageBack','editImageTool','editImageBrush','editImageStrength','editImageClear','editImageInstruction','editImageMake'];
    function lock(value) {for(const name of controls)field(name).disabled=value;field('editImageMask').style.pointerEvents=value?'none':'';field('editImageCancel').hidden=!value;}
    function close() {if(operating)return;current=undefined;pointer=last=undefined;++version;modal().close();}
    async function open(row) {
        if(operating||busy())throw Error('请先等待当前操作结束。');
        const config=connection(row),support=inpaintSupport(config);if(!support.supported)throw Error(support.reason);
        originalEditPrompt(row);
        if(!row?.blob || row.blob.size>32*1024*1024)throw Error('原图不存在或超过 32 MiB。');
        const token=++version,url=URL.createObjectURL(row.blob),image=new Image();
        try {
            image.src=url;await image.decode();if(disposed||token!==version)return;
            if(busy())throw Error('另一项操作已经开始，请稍后再打开修图。');
            const width=image.naturalWidth,height=image.naturalHeight;
            if(width<64||height<64||width>4096||height>4096||width*height>4194304)throw Error('这张图超过当前局部修图的画幅上限。');
            if(support.protocol==='nai'&&(width%64||height%64||width>2048||height>2048||width*height>3145728))throw Error('这张图的尺寸不适合 NAI 局部修图，未发送请求。');
            for(const name of ['editImageOriginal','editImageMask']){const canvas=field(name);canvas.width=width;canvas.height=height;}
            const original=field('editImageOriginal').getContext('2d');if(!original)throw Error('无法创建修图画布。');original.drawImage(image,0,0);
            current={row,connection:config,width,height,token};pointer=last=undefined;
            field('editImageInstruction').value='';field('editImageTool').value='draw';field('editImageStrength').value='0.6';
            field('editImageLabel').textContent=(row.title || row.poster?.name || '所选图片')+' · '+width+'×'+height+' · '+support.model;
            message('涂选后，原图与遮罩会一起交给编辑接口。');lock(false);
            if(!modal().open)modal().showModal();
        }finally{URL.revokeObjectURL(url);}
    }
    function point(event) {const canvas=field('editImageMask'),rect=canvas.getBoundingClientRect();return {x:(event.clientX-rect.left)*canvas.width/rect.width,y:(event.clientY-rect.top)*canvas.height/rect.height};}
    function stroke(a,b) {
        const canvas=field('editImageMask'),ctx=canvas.getContext('2d');
        ctx.save();ctx.globalCompositeOperation=field('editImageTool').value==='erase'?'destination-out':'source-over';
        ctx.strokeStyle='rgba(255,55,75,0.5)';ctx.fillStyle=ctx.strokeStyle;ctx.lineWidth=Number(field('editImageBrush').value);ctx.lineCap='round';ctx.lineJoin='round';
        ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
        if(a.x===b.x&&a.y===b.y){ctx.beginPath();ctx.arc(a.x,a.y,ctx.lineWidth/2,0,Math.PI*2);ctx.fill();}ctx.restore();
    }
    async function submit() {
        if(!current||operating||busy())return;
        const request=current,instruction=field('editImageInstruction').value.trim();
        if(!instruction){message('请先说明涂选区域需要改成什么。');return;}
        operating=true;lock(true);
        const controller=new AbortController();activeController=controller;
        try {
            await run(async parentSignal=>{
                const stop=()=>controller.abort(parentSignal.reason);
                parentSignal.addEventListener('abort',stop,{once:true});if(parentSignal.aborted)stop();
                const signal=controller.signal;
                try {
                const overlay=field('editImageMask'),selection=overlay.getContext('2d').getImageData(0,0,request.width,request.height);
                const pixels=editMaskPixels(selection,request.connection.imageProtocol),maskCanvas=document.createElement('canvas');
                maskCanvas.width=request.width;maskCanvas.height=request.height;
                const ctx=maskCanvas.getContext('2d'),data=ctx.createImageData(request.width,request.height);data.data.set(pixels.data);ctx.putImageData(data,0,0);
                const [image,mask]=await Promise.all([toBlob(field('editImageOriginal')),toBlob(maskCanvas)]);
                signal.throwIfAborted();if(disposed||request!==current)throw Error('修图窗口已变化，请重新打开。');
                const args={...request,instruction,strength:Number(field('editImageStrength').value),image,mask};
                message('等待编辑接口返回新版本…');
                try {
                    const result=await generateEdit(args,signal);signal.throwIfAborted();await onResult(result,args);signal.throwIfAborted();
                    if(!disposed && current===request) {current=undefined;pointer=last=undefined;++version;modal().close();}
                    message('新版本已保存，原图保留。');status('局部修图已生成新版本。','success');
                }
                catch(error){message(error.message);throw error;}
                }finally{parentSignal.removeEventListener('abort',stop);}
            });
        }catch(error){message(error.message);status(error.message,'warning');}
        finally{activeController=undefined;operating=false;if(!disposed)lock(false);}
    }
    function bind() {
        field('editImageBack').onclick=close;
        field('editImageCancel').onclick=()=>{activeController?.abort(new DOMException('已取消局部修图等待。服务端可能仍在执行，原图保留。','AbortError'));message('已停止等待。服务端可能仍在执行，原图保留。');};
        modal().addEventListener('cancel',event=>{if(operating)event.preventDefault();else{current=undefined;++version;}});
        field('editImageClear').onclick=()=>{if(!operating){const canvas=field('editImageMask');canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);}};
        const canvas=field('editImageMask');
        canvas.addEventListener('pointerdown',event=>{if(operating||!current||pointer!==undefined)return;event.preventDefault();pointer=event.pointerId;canvas.setPointerCapture?.(pointer);last=point(event);stroke(last,last);});
        canvas.addEventListener('pointermove',event=>{if(operating||event.pointerId!==pointer||!last)return;event.preventDefault();const next=point(event);stroke(last,next);last=next;});
        for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,event=>{if(event.pointerId===pointer){pointer=undefined;last=undefined;}});
        field('editImageMake').onclick=()=>void submit();
    }
    return {bind,open,close,submit,dispose(){disposed=true;++version;current=undefined;pointer=last=undefined;activeController?.abort('dispose');modal()?.close?.();}};
}
