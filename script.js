/*
    script.js — App principal para upload, organização, carimbo e export
    Principais lib dependências (carregadas via CDN em index.html):
        - pdf.js (pdfjsLib)
        - jsPDF (window.jspdf)
        - Sortable (Sortable)

    Observações:
        - Páginas são padronizadas para A4 (595 x 842 px) sem distorção, com centralização.
        - Permite upload múltiplo, reorder via Sortable, seleção e edição por página.
        - Carimbo pode ser PDF (primeira página) ou imagem.
        - Editor individual permite mover/resize/rotate/opacidade do carimbo por página.
*/

// Page format presets (units: px for jsPDF with unit 'px')
const PAGE_FORMATS = {
    A4: { w: 595, h: 842 },
    Letter: { w: 612, h: 792 },
    Legal: { w: 612, h: 1008 },
    A3: { w: 842, h: 1191 }
};
let currentFormatKey = 'A4';

function getCurrentPageSize(){
    if(currentFormatKey === 'Custom'){
        const w = Number(document.getElementById('custom-width')?.value) || 595;
        const h = Number(document.getElementById('custom-height')?.value) || 842;
        return {w,h};
    }
    return PAGE_FORMATS[currentFormatKey] || PAGE_FORMATS.A4;
}

pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js';

let allPages = []; // ordem preservada — objetos {id, sourceCanvas, a4Canvas, rotation, selected, deleted, stamp}
let currentEditorIndex = 0;
let globalStamp = null; // {img, dataUrl}

const dom = {
    fileInput: document.getElementById('file-input'),
    dropzone: document.getElementById('dropzone'),
    pagesGallery: document.getElementById('pages-gallery'),
    stampUpload: document.getElementById('stamp-upload'),
    stampPreview: document.getElementById('stamp-preview'),
    stampSize: document.getElementById('stamp-size'),
    stampOpacity: document.getElementById('stamp-opacity'),
    stampRotation: document.getElementById('stamp-rotation'),
    stampPosition: document.getElementById('stamp-position'),
    applyStampAll: document.getElementById('apply-stamp-all'),
    clearStamp: document.getElementById('clear-stamp'),
    prevPage: document.getElementById('prev-page'),
    nextPage: document.getElementById('next-page'),
    editorCanvas: document.getElementById('editor-canvas'),
    editorStampImg: document.getElementById('editor-stamp'),
    editorPageNumber: document.getElementById('editor-page-number'),
    editorSize: document.getElementById('editor-size'),
    editorOpacity: document.getElementById('editor-opacity'),
    editorRotation: document.getElementById('editor-rotation'),
    editorSave: document.getElementById('editor-save'),
    btnSelectFiles: document.getElementById('btn-select-files'),
    btnAddMore: document.getElementById('btn-add-more'),
    btnExport: document.getElementById('btn-export'),
    selectAllBtn: document.getElementById('btn-select-all'),
    deselectAllBtn: document.getElementById('btn-deselect-all'),
    modal: document.getElementById('modal'),
    modalBody: document.getElementById('modal-body'),
    modalClose: document.getElementById('modal-close')
};

// Helpers
function fileToImage(file){
    return new Promise((resolve,reject)=>{
        const img = new Image();
        img.onload = ()=>resolve(img);
        img.onerror = reject;
        img.src = URL.createObjectURL(file);
    });
}

async function renderPdfToCanvases(file){
    const loading = pdfjsLib.getDocument({data: await file.arrayBuffer()});
    const pdf = await loading.promise;
    const canvases = [];
    for(let p=1;p<=pdf.numPages;p++){
        const page = await pdf.getPage(p);
        const viewport = page.getViewport({scale:1});
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext('2d');
        await page.render({canvasContext:ctx, viewport}).promise;
        canvases.push(canvas);
    }
    return canvases;
}

function scaleImageToA4Canvas(img){
    const pageSize = getCurrentPageSize();
    const canvas = document.createElement('canvas');
    canvas.width = pageSize.w;
    canvas.height = pageSize.h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    const ratio = Math.min(canvas.width / img.width, canvas.height / img.height);
    const dw = Math.round(img.width * ratio);
    const dh = Math.round(img.height * ratio);
    const dx = Math.round((canvas.width - dw)/2);
    const dy = Math.round((canvas.height - dh)/2);
    ctx.drawImage(img,0,0,img.width,img.height,dx,dy,dw,dh);
    return canvas;
}

function canvasToThumbnailDataURL(canvas){
    const w = 300; const ratio = w / canvas.width;
    const h = Math.round(canvas.height * ratio);
    const tmp = document.createElement('canvas');
    tmp.width = w; tmp.height = h;
    tmp.getContext('2d').drawImage(canvas,0,0,w,h);
    return tmp.toDataURL('image/png');
}

function createPageObject(sourceCanvas){
    // create standardized canvas from source using current page size
    const pageSize = getCurrentPageSize();
    const a4 = createStandardCanvasFromSource(sourceCanvas, pageSize, 0);
    return {
        id: cryptoRandomId(),
        sourceCanvas, // original source
        a4Canvas: a4,
        rotation: 0,
        selected: false,
        deleted: false,
        stamp: null // per-page stamp config {dataUrl, size, opacity, rotation, pos:{x,y} or preset}
    };
}

function createStandardCanvasFromSource(sourceCanvas, pageSize, rotation=0){
    // create canvas with pageSize, draw source centered and scaled, apply rotation
    // rotation in degrees (0,90,180,270)
    const tmp = document.createElement('canvas');
    // determine rotated dimensions
    const rot = ((rotation % 360)+360)%360;
    const rotated = (rot === 90 || rot === 270);
    const outW = pageSize.w;
    const outH = pageSize.h;
    tmp.width = rotated ? outH : outW;
    tmp.height = rotated ? outW : outH;
    const ctx = tmp.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0,0,tmp.width,tmp.height);
    ctx.save();
    // translate to center for rotation
    ctx.translate(tmp.width/2, tmp.height/2);
    ctx.rotate(rot * Math.PI/180);
    // compute scale to fit source into outW/outH (pre-rotation)
    const targetW = outW;
    const targetH = outH;
    const ratio = Math.min(targetW / sourceCanvas.width, targetH / sourceCanvas.height);
    const dw = Math.round(sourceCanvas.width * ratio);
    const dh = Math.round(sourceCanvas.height * ratio);
    ctx.drawImage(sourceCanvas, -dw/2, -dh/2, dw, dh);
    ctx.restore();
    // normalize result to standard canvas size (outW x outH)
    const norm = document.createElement('canvas'); norm.width = outW; norm.height = outH; const nctx = norm.getContext('2d'); nctx.fillStyle='#fff'; nctx.fillRect(0,0,norm.width,norm.height);
    // center tmp content into norm
    const sratio = Math.min(norm.width/tmp.width, norm.height/tmp.height);
    const dw2 = Math.round(tmp.width * sratio); const dh2 = Math.round(tmp.height * sratio);
    nctx.drawImage(tmp, 0,0,tmp.width,tmp.height, Math.round((norm.width-dw2)/2), Math.round((norm.height-dh2)/2), dw2, dh2);
    return norm;
}

function cryptoRandomId(){ return Math.random().toString(36).slice(2,9); }

function regenerateAllA4Canvases(){
    const pageSize = getCurrentPageSize();
    allPages.forEach(p=>{ if(!p.deleted){ p.a4Canvas = createStandardCanvasFromSource(p.sourceCanvas, pageSize, p.rotation||0); } });
}

// Gallery DOM
async function renderGallery(){
    const gallery = dom.pagesGallery;
    gallery.innerHTML = '';
    for(const [idx, p] of allPages.entries()){
        if(p.deleted) continue;
        const el = document.createElement('div'); el.className='page-thumb'; el.dataset.index = idx;
        const img = document.createElement('img');
        img.alt = `Página ${idx+1}`;
        // create thumbnail canvas and composite stamp preview if present
        const thumbW = 300;
        const ratio = thumbW / p.a4Canvas.width;
        const thumbH = Math.round(p.a4Canvas.height * ratio);
        const tmp = document.createElement('canvas'); tmp.width = thumbW; tmp.height = thumbH;
        const tctx = tmp.getContext('2d');
        tctx.fillStyle = '#fff'; tctx.fillRect(0,0,tmp.width,tmp.height);
        tctx.drawImage(p.a4Canvas, 0,0, tmp.width, tmp.height);
        if(p.stamp && p.stamp.dataUrl){
            try{
                const sImg = await loadImageFromDataUrl(p.stamp.dataUrl);
                const sizeFactor = (p.stamp.size||100)/100;
                const baseWidth = tmp.width * 0.25;
                const sw = Math.round(baseWidth * sizeFactor);
                const sh = Math.round(sw * (sImg.height / Math.max(1,sImg.width)));
                let dx=0, dy=0; const margin=6;
                if(p.stamp.position && p.stamp.position!=='custom'){
                    switch(p.stamp.position){
                        case 'bottom-right': dx = tmp.width - sw - margin; dy = tmp.height - sh - margin; break;
                        case 'bottom-left': dx = margin; dy = tmp.height - sh - margin; break;
                        case 'top-right': dx = tmp.width - sw - margin; dy = margin; break;
                        case 'top-left': dx = margin; dy = margin; break;
                        case 'center': dx = (tmp.width - sw)/2; dy = (tmp.height - sh)/2; break;
                        default: dx = tmp.width - sw - margin; dy = tmp.height - sh - margin;
                    }
                } else if(p.stamp.pos){
                    // map pos (stored relative to a4Canvas) to thumbnail coordinates
                    dx = Math.round((p.stamp.pos.x / p.a4Canvas.width) * tmp.width);
                    dy = Math.round((p.stamp.pos.y / p.a4Canvas.height) * tmp.height);
                }
                tctx.save(); tctx.globalAlpha = p.stamp.opacity ?? 0.7; tctx.translate(dx + sw/2, dy + sh/2); tctx.rotate((p.stamp.rotation||0) * Math.PI/180); tctx.drawImage(sImg, -sw/2, -sh/2, sw, sh); tctx.restore();
            }catch(err){ console.warn('Erro ao renderizar carimbo em miniatura', err); }
        }
        img.src = tmp.toDataURL('image/png');
        el.appendChild(img);

        const controls = document.createElement('div'); controls.className='thumb-controls';
        const leftBtn = document.createElement('button'); leftBtn.className='btn'; leftBtn.textContent='↺';
        const rightBtn = document.createElement('button'); rightBtn.className='btn'; rightBtn.textContent='↻';
        const zoomBtn = document.createElement('button'); zoomBtn.className='btn'; zoomBtn.textContent='🔍';
        const delBtn = document.createElement('button'); delBtn.className='btn'; delBtn.textContent='🗑';
        const checkbox = document.createElement('input'); checkbox.type='checkbox'; checkbox.checked = !!p.selected;

        controls.appendChild(leftBtn); controls.appendChild(rightBtn); controls.appendChild(zoomBtn); controls.appendChild(delBtn); controls.appendChild(checkbox);
        el.appendChild(controls);

        leftBtn.onclick = ()=>{ p.rotation = (p.rotation - 90) % 360; applyRotationToA4(p); renderGallery(); };
        rightBtn.onclick = ()=>{ p.rotation = (p.rotation + 90) % 360; applyRotationToA4(p); renderGallery(); };
        zoomBtn.onclick = ()=>{ openModalWithCanvas(p.a4Canvas); };
        delBtn.onclick = ()=>{ p.deleted = true; renderGallery(); updateEditorIndexAfterChange(); };
        checkbox.onchange = (e)=>{ p.selected = e.target.checked; };

        // click to open editor for this page
        img.onclick = ()=>{ currentEditorIndex = idx; loadEditorPage(); scrollToEditor(); };

        gallery.appendChild(el);
        // allow event loop to breathe on large sets
        await new Promise(r=>setTimeout(r,0));
    }

    // make sortable
    Sortable.create(gallery,{
        animation:150,
        onEnd: (evt)=>{
            const oldIndex = evt.oldIndex; const newIndex = evt.newIndex;
            if(oldIndex===newIndex) return;
            const moved = allPages.splice(oldIndex,1)[0];
            allPages.splice(newIndex,0,moved);
            renderGallery();
            updateEditorIndexAfterChange();
        }
    });
}

function applyRotationToA4(page){
    // regenerate standardized canvas from original sourceCanvas applying rotation
    const pageSize = getCurrentPageSize();
    page.a4Canvas = createStandardCanvasFromSource(page.sourceCanvas, pageSize, page.rotation || 0);
}

function openModalWithCanvas(canvas){
    dom.modalBody.innerHTML='';
    // wrapper for controls + canvas
    const controls = document.createElement('div'); controls.className='modal-controls';
    const zoomIn = document.createElement('button'); zoomIn.className='btn'; zoomIn.textContent='+';
    const zoomOut = document.createElement('button'); zoomOut.className='btn'; zoomOut.textContent='-';
    const slider = document.createElement('input'); slider.type='range'; slider.min=10; slider.max=400; slider.value=100;
    controls.appendChild(zoomOut); controls.appendChild(slider); controls.appendChild(zoomIn);
    const c = document.createElement('canvas'); const ctx = c.getContext('2d'); c._orig = canvas; c._scale = 1;
    function renderScaled(){
        const s = c._scale;
        c.width = Math.round(canvas.width * s);
        c.height = Math.round(canvas.height * s);
        ctx.setTransform(1,0,0,1,0,0);
        ctx.fillStyle = '#fff'; ctx.fillRect(0,0,c.width,c.height);
        ctx.drawImage(canvas,0,0,c.width,c.height);
    }
    slider.addEventListener('input', ()=>{ c._scale = Number(slider.value)/100; renderScaled(); });
    zoomIn.addEventListener('click', ()=>{ slider.value = Math.min(400, Number(slider.value)+10); slider.dispatchEvent(new Event('input')); });
    zoomOut.addEventListener('click', ()=>{ slider.value = Math.max(10, Number(slider.value)-10); slider.dispatchEvent(new Event('input')); });
    // initial render
    c.style.maxWidth='90vw'; c.style.height='auto';
    dom.modalBody.appendChild(controls);
    dom.modalBody.appendChild(c);
    c._scale = 1; slider.value = 100; renderScaled();
    dom.modal.classList.remove('hidden'); dom.modal.setAttribute('aria-hidden','false');
}
dom.modalClose?.addEventListener('click',()=>{ dom.modal.classList.add('hidden'); dom.modal.setAttribute('aria-hidden','true'); dom.modalBody.innerHTML=''; });

function scrollToEditor(){ document.getElementById('editor-section').scrollIntoView({behavior:'smooth'}); }

function updateEditorIndexAfterChange(){ if(currentEditorIndex >= allPages.length) currentEditorIndex = Math.max(0, allPages.length-1); loadEditorPage(); }

// File upload handlers
dom.btnSelectFiles.onclick = ()=> dom.fileInput.click();
dom.btnAddMore.onclick = ()=> dom.fileInput.click();
dom.fileInput.addEventListener('change', handleFilesFromInput);
dom.dropzone.addEventListener('dragover', e=>{ e.preventDefault(); dom.dropzone.classList.add('dragover'); });
dom.dropzone.addEventListener('dragleave', ()=>dom.dropzone.classList.remove('dragover'));
dom.dropzone.addEventListener('drop', e=>{ e.preventDefault(); dom.dropzone.classList.remove('dragover'); handleFiles(e.dataTransfer.files); });

async function handleFilesFromInput(e){ await handleFiles(e.target.files); e.target.value=''; }

async function handleFiles(fileList){
    const files = Array.from(fileList);
    for(const file of files){
        try{
            if(file.type === 'application/pdf'){
                const canvases = await renderPdfToCanvases(file);
                canvases.forEach(c=>{ const pageObj = createPageObject(c); allPages.push(pageObj); });
            } else {
                const img = await fileToImage(file);
                const srcCanvas = document.createElement('canvas'); srcCanvas.width = img.width; srcCanvas.height = img.height; srcCanvas.getContext('2d').drawImage(img,0,0);
                const pageObj = createPageObject(srcCanvas);
                allPages.push(pageObj);
            }
        }catch(err){ console.error('Erro ao processar arquivo',file,err); }
    }
    renderGallery(); updateEditorIndexAfterChange();
}

// Stamp upload and preview
dom.stampUpload.addEventListener('change', async (e)=>{
    const file = e.target.files && e.target.files[0]; if(!file) return;
    if(file.type === 'application/pdf'){
        const canvases = await renderPdfToCanvases(file);
        const url = canvases[0].toDataURL('image/png');
        const img = new Image(); img.onload = ()=>{ globalStamp = {img, dataUrl: url}; dom.stampPreview.innerHTML = ''; dom.stampPreview.appendChild(img); img.style.maxWidth='100%'; img.style.maxHeight='100%'; };
        img.src = url;
    } else {
        const img = await fileToImage(file);
        globalStamp = {img, dataUrl: img.src}; dom.stampPreview.innerHTML=''; dom.stampPreview.appendChild(img); img.style.maxWidth='100%'; img.style.maxHeight='100%';
    }
});

// Apply stamp to selected pages
dom.applyStampAll.addEventListener('click', ()=>{
    if(!globalStamp){ alert('Carregue um carimbo primeiro.'); return; }
    const size = Number(dom.stampSize.value);
    const opacity = Number(dom.stampOpacity.value)/100;
    const rotation = Number(dom.stampRotation.value);
    const position = dom.stampPosition.value;
    allPages.forEach(p=>{ if(!p.deleted && p.selected){ p.stamp = { dataUrl: globalStamp.dataUrl, size, opacity, rotation, position }; } });
    renderGallery();
});

dom.clearStamp.addEventListener('click', ()=>{
    allPages.forEach(p=>{ if(p.selected) p.stamp = null; }); renderGallery();
});

// Select/deselect all
dom.selectAllBtn?.addEventListener('click', ()=>{ allPages.forEach(p=>p.selected = true); renderGallery(); });
dom.deselectAllBtn?.addEventListener('click', ()=>{ allPages.forEach(p=>p.selected = false); renderGallery(); });

// Editor functions
function loadEditorPage(){
    if(allPages.length===0){ dom.editorPageNumber.textContent='Página 0 / 0'; dom.editorCanvas.width=800; dom.editorCanvas.height=1120; const ctx = dom.editorCanvas.getContext('2d'); ctx.fillStyle='#fff'; ctx.fillRect(0,0,dom.editorCanvas.width,dom.editorCanvas.height); dom.editorStampImg.style.display='none'; return; }
    const page = allPages[currentEditorIndex];
    dom.editorPageNumber.textContent = `Página ${currentEditorIndex+1} / ${allPages.length}`;
    // fit canvas to container width using the page's standardized canvas size
    const container = document.getElementById('editor-canvas-container');
    const rect = container.getBoundingClientRect();
    const pageCanvas = page.a4Canvas || createStandardCanvasFromSource(page.sourceCanvas, getCurrentPageSize(), page.rotation||0);
    const scale = Math.min(1, rect.width / pageCanvas.width);
    dom.editorCanvas.width = Math.round(pageCanvas.width * scale);
    dom.editorCanvas.height = Math.round(pageCanvas.height * scale);
    const ctx = dom.editorCanvas.getContext('2d');
    ctx.clearRect(0,0,dom.editorCanvas.width,dom.editorCanvas.height);
    ctx.drawImage(pageCanvas, 0,0, dom.editorCanvas.width, dom.editorCanvas.height);

    // setup stamp overlay
    if(page.stamp){
        dom.editorStampImg.style.display = 'block';
        dom.editorSize.value = page.stamp.size || 100;
        dom.editorOpacity.value = Math.round((page.stamp.opacity||0.7)*100);
        dom.editorRotation.value = page.stamp.rotation || 0;
        const applyOverlay = ()=>{
            const size = Number(dom.editorSize.value);
            const opacity = Number(dom.editorOpacity.value)/100;
            const rotation = Number(dom.editorRotation.value);
            const stampW = (dom.editorCanvas.width * 0.25) * (size/100);
            const stampH = stampW * (dom.editorStampImg.naturalHeight / Math.max(1, dom.editorStampImg.naturalWidth));
            let px=0, py=0; const margin = 12;
            switch(page.stamp.position){
                case 'bottom-right': px = dom.editorCanvas.width - stampW - margin; py = dom.editorCanvas.height - stampH - margin; break;
                case 'bottom-left': px = margin; py = dom.editorCanvas.height - stampH - margin; break;
                case 'top-right': px = dom.editorCanvas.width - stampW - margin; py = margin; break;
                case 'top-left': px = margin; py = margin; break;
                case 'center': px = (dom.editorCanvas.width - stampW)/2; py = (dom.editorCanvas.height - stampH)/2; break;
                case 'custom':
                    px = (page.stamp.pos?.x || 50) * (dom.editorCanvas.width / page.a4Canvas.width);
                    py = (page.stamp.pos?.y || 50) * (dom.editorCanvas.height / page.a4Canvas.height);
                    break;
                default: px = dom.editorCanvas.width - stampW - margin; py = dom.editorCanvas.height - stampH - margin;
            }
            dom.editorStampImg.style.width = `${stampW}px`;
            dom.editorStampImg.style.height = `${stampH}px`;
            dom.editorStampImg.style.left = `${px}px`;
            dom.editorStampImg.style.top = `${py}px`;
            dom.editorStampImg.style.opacity = opacity;
            dom.editorStampImg.style.transform = `rotate(${rotation}deg)`;
            makeDraggable(dom.editorStampImg);
        };
        dom.editorStampImg.onload = applyOverlay;
        dom.editorStampImg.src = page.stamp.dataUrl;
        // if already loaded (cache), call now
        if(dom.editorStampImg.naturalWidth > 0) applyOverlay();
    } else {
        dom.editorStampImg.style.display='none';
    }
}

dom.prevPage.addEventListener('click', ()=>{ if(currentEditorIndex>0){ currentEditorIndex--; loadEditorPage(); } });
dom.nextPage.addEventListener('click', ()=>{ if(currentEditorIndex<allPages.length-1){ currentEditorIndex++; loadEditorPage(); } });

function makeDraggable(el){
    let dragging=false, startX=0, startY=0, origX=0, origY=0;
    const container = document.getElementById('editor-canvas-container');
    function clamp(v, a, b){ return Math.max(a, Math.min(b, v)); }
    el.onpointerdown = (ev)=>{
        ev.preventDefault(); dragging=true; el.setPointerCapture(ev.pointerId);
        startX = ev.clientX; startY = ev.clientY;
        origX = parseFloat(el.style.left || '0') || 0; origY = parseFloat(el.style.top || '0') || 0;
        el.style.cursor='grabbing';
    };
    function onMove(ev){ if(!dragging) return; const dx = ev.clientX - startX; const dy = ev.clientY - startY; const newLeft = origX + dx; const newTop = origY + dy; const maxLeft = container.clientWidth - el.clientWidth; const maxTop = container.clientHeight - el.clientHeight; el.style.left = clamp(newLeft, 0, Math.max(0, maxLeft)) + 'px'; el.style.top = clamp(newTop, 0, Math.max(0, maxTop)) + 'px'; }
    function onUp(ev){ if(!dragging) return; dragging=false; try{ el.releasePointerCapture(ev.pointerId); }catch(e){} el.style.cursor='grab'; }
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
}

// sliders update live
dom.editorSize.addEventListener('input', ()=>{ if(dom.editorStampImg.style.display==='none') return; const percent = Number(dom.editorSize.value); const base = dom.editorCanvas.width * 0.25; const w = base * (percent/100); const h = w * (dom.editorStampImg.naturalHeight / Math.max(1, dom.editorStampImg.naturalWidth)); dom.editorStampImg.style.width = `${w}px`; dom.editorStampImg.style.height = `${h}px`; });
dom.editorOpacity.addEventListener('input', ()=>{ dom.editorStampImg.style.opacity = Number(dom.editorOpacity.value)/100; });
dom.editorRotation.addEventListener('input', ()=>{ dom.editorStampImg.style.transform = `rotate(${dom.editorRotation.value}deg)`; });

dom.editorSave.addEventListener('click', ()=>{
    const page = allPages[currentEditorIndex];
    if(!page) return;
    if(dom.editorStampImg.style.display==='none'){ page.stamp = null; alert('Sem carimbo nesta página.'); renderGallery(); return; }
    const left = parseFloat(dom.editorStampImg.style.left||0); const top = parseFloat(dom.editorStampImg.style.top||0);
    // convert overlay position to a4Canvas coordinate space
    const posX = Math.round(left * (page.a4Canvas.width / dom.editorCanvas.width));
    const posY = Math.round(top * (page.a4Canvas.height / dom.editorCanvas.height));
    page.stamp = page.stamp || {};
    page.stamp.dataUrl = dom.editorStampImg.src;
    page.stamp.size = Number(dom.editorSize.value);
    page.stamp.opacity = Number(dom.editorOpacity.value)/100;
    page.stamp.rotation = Number(dom.editorRotation.value);
    page.stamp.position = 'custom';
    page.stamp.pos = { x: posX, y: posY };
    alert('Alterações salvas nesta página.'); renderGallery();
});

// Export final PDF
dom.btnExport.addEventListener('click', async ()=>{
    if(allPages.filter(p=>!p.deleted).length===0){ alert('Nenhuma página para exportar.'); return; }
    const exportMode = document.getElementById('export-format')?.value || 'standard';
    const { jsPDF } = window.jspdf;
    let pdf = null;
    let firstAdded = false;
    // if standardizing, regenerate canvases using selected format
    if(exportMode === 'standard'){ regenerateAllA4Canvases(); }

    for(const p of allPages){ if(p.deleted) continue;
        // determine output canvas size
        const out = document.createElement('canvas');
        if(exportMode === 'original'){
            out.width = p.sourceCanvas.width; out.height = p.sourceCanvas.height;
        } else {
            const sz = getCurrentPageSize(); out.width = sz.w; out.height = sz.h;
        }
        const ctx = out.getContext('2d'); ctx.fillStyle='#fff'; ctx.fillRect(0,0,out.width,out.height);
        // draw base page (if original, draw sourceCanvas scaled to out; if standard, draw p.a4Canvas)
        if(exportMode === 'original'){
            // draw source centered and scaled to out
            const ratio = Math.min(out.width / p.sourceCanvas.width, out.height / p.sourceCanvas.height);
            const dw = Math.round(p.sourceCanvas.width * ratio); const dh = Math.round(p.sourceCanvas.height * ratio);
            ctx.drawImage(p.sourceCanvas, 0,0,p.sourceCanvas.width,p.sourceCanvas.height, Math.round((out.width-dw)/2), Math.round((out.height-dh)/2), dw, dh);
        } else {
            ctx.drawImage(p.a4Canvas,0,0,out.width,out.height);
        }
        // draw stamp if exists
        const s = p.stamp;
        if(s && s.dataUrl){
            const img = await loadImageFromDataUrl(s.dataUrl);
            const sizeFactor = (s.size||100)/100;
            const baseWidth = out.width * 0.25;
            const sw = Math.round(baseWidth * sizeFactor);
            const sh = Math.round(sw * (img.height / Math.max(1,img.width)));
            let dx=0, dy=0; const margin=12;
            if(s.position && s.position!=='custom'){
                switch(s.position){
                    case 'bottom-right': dx = out.width - sw - margin; dy = out.height - sh - margin; break;
                    case 'bottom-left': dx = margin; dy = out.height - sh - margin; break;
                    case 'top-right': dx = out.width - sw - margin; dy = margin; break;
                    case 'top-left': dx = margin; dy = margin; break;
                    case 'center': dx = (out.width - sw)/2; dy = (out.height - sh)/2; break;
                    default: dx = out.width - sw - margin; dy = out.height - sh - margin;
                }
            } else if(s.pos){
                // s.pos is stored relative to p.a4Canvas pixels. Map to out canvas
                const refW = p.a4Canvas.width; const refH = p.a4Canvas.height;
                dx = Math.round((s.pos.x / Math.max(1, refW)) * out.width);
                dy = Math.round((s.pos.y / Math.max(1, refH)) * out.height);
            }
            ctx.save(); ctx.globalAlpha = s.opacity ?? 0.7;
            ctx.translate(dx + sw/2, dy + sh/2);
            ctx.rotate((s.rotation||0) * Math.PI/180);
            ctx.drawImage(img, -sw/2, -sh/2, sw, sh);
            ctx.restore();
        }
        const dataUrl = out.toDataURL('image/jpeg', 1.0);
        if(!firstAdded){ pdf = new jsPDF({ unit:'px', format:[out.width, out.height] }); pdf.addImage(dataUrl,'JPEG',0,0,out.width,out.height); firstAdded=true; }
        else { try{ pdf.addPage([out.width, out.height]); }catch(e){ pdf.addPage(); } pdf.addImage(dataUrl,'JPEG',0,0,out.width,out.height); }
    }
    pdf.save('documento-carimbado.pdf');
});

function loadImageFromDataUrl(url){ return new Promise((res,rej)=>{ const i=new Image(); i.onload=()=>res(i); i.onerror=rej; i.src = url; }); }

// Init
// wire page format controls
const pageFormatSelect = document.getElementById('page-format-select');
const customWidthInput = document.getElementById('custom-width');
const customHeightInput = document.getElementById('custom-height');
const customRowW = document.getElementById('custom-size-row');
const customRowH = document.getElementById('custom-size-row-h');
pageFormatSelect?.addEventListener('change', (e)=>{
    currentFormatKey = e.target.value;
    if(currentFormatKey === 'Custom'){ customRowW.style.display='inline-block'; customRowH.style.display='inline-block'; }
    else { customRowW.style.display='none'; customRowH.style.display='none'; }
    regenerateAllA4Canvases(); renderGallery(); loadEditorPage();
});
customWidthInput?.addEventListener('change', ()=>{ regenerateAllA4Canvases(); renderGallery(); loadEditorPage(); });
customHeightInput?.addEventListener('change', ()=>{ regenerateAllA4Canvases(); renderGallery(); loadEditorPage(); });

renderGallery(); loadEditorPage();

