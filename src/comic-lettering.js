const comicLetterFont = '"Noto Sans CJK SC","Noto Sans SC","Microsoft YaHei",sans-serif';
const comicLetterWeights = {dialogue:'700',thought:'600',caption:'600',sfx:'italic 700'};

// The scan uses coordinates on the source image, independent of page size and its letterboxing.
export function readComicAreas(raw) {
    if (raw?.usable !== true) return null;
    const areas = {};
    for (const name of ['faces','bodies','props','spaces']) {
        if (!Array.isArray(raw[name]) || raw[name].length>24) return null;
        const valid = raw[name].every(box=>Array.isArray(box) && box.length===4 &&
            box.every(n=>Number.isInteger(n) && n>=0 && n<=1000) && box[2]>box[0] && box[3]>box[1]);
        if (!valid) return null;
        areas[name] = raw[name];
    }
    return areas;
}

function comicWrap(ctx,text,width) {
    const lines = [];
    for (const paragraph of text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean)) {
        let line = '';
        for (const char of paragraph) {
            if (line && ctx.measureText(line+char).width>width) {
                const tail = Array.from(line).at(-1);
                // Keep closing punctuation with the preceding character when possible.
                if (/^[，。！？；：、）》】」』…]$/u.test(char) && line.length>tail.length) {
                    lines.push(line.slice(0,-tail.length).trimEnd());
                    line = tail;
                } else {
                    lines.push(line.trimEnd());
                    line = '';
                }
            }
            line += char;
        }
        lines.push(line);
    }
    return lines;
}

function measureComicLetter(ctx,entry,size,width) {
    const font = comicLetterWeights[entry.type]+' '+size+'px '+comicLetterFont;
    ctx.font = font;
    const lines = comicWrap(ctx,entry.text,width);
    const step = Math.ceil(size*1.42), pad = Math.ceil(size*0.36)+3;
    const inkWidth = Math.ceil(Math.max(...lines.map(line=>ctx.measureText(line).width)));
    return {font,lines,step,pad,width:inkWidth+2*pad,height:lines.length*step+2*pad,stroke:Math.max(2.5,size*0.15)};
}

function comicAreaRect(art,box,pad=0) {
    const [x1,y1,x2,y2] = box;
    return {x:art.x+x1/1000*art.width-pad,y:art.y+y1/1000*art.height-pad,
        width:(x2-x1)/1000*art.width+2*pad,height:(y2-y1)/1000*art.height+2*pad};
}

function comicOverlap(a,b) {
    const width = Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x);
    const height = Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y);
    return Math.max(0,width)*Math.max(0,height);
}

function comicSize(art) {
    return Math.min(37,Math.max(25,Math.round(Math.min(art.width,art.height)*0.06)));
}

export function placeComicLetters(ctx,art,letters,areas) {
    const entries = letters.filter(entry=>entry.text?.trim());
    if (!entries.length) return [];
    if (!areas?.spaces?.length) return null;
    const safety = Math.max(15,Math.min(art.width,art.height)*0.035);
    const faces = areas.faces.map(box=>comicAreaRect(art,box,safety));
    const bodies = areas.bodies.map(box=>comicAreaRect(art,box,4));
    const props = areas.props.map(box=>comicAreaRect(art,box,6));
    const spaces = areas.spaces.map(box=>comicAreaRect(art,box));
    const inset = 10;
    const ideal = comicSize(art);

    // Try the best few candidates per line. This avoids consuming the only long-dialogue slot
    // with an early, short sound effect, while keeping the search small on a phone.
    const candidates = entries.map(entry=>{
        const choices = [];
        for (const space of spaces) {
            const x = Math.max(space.x,art.x+inset), y = Math.max(space.y,art.y+inset);
            const right = Math.min(space.x+space.width,art.x+art.width-inset);
            const bottom = Math.min(space.y+space.height,art.y+art.height-inset);
            for (let size=ideal;size>=24;size-=2) {
                const maxWidth = right-x-2*(Math.ceil(size*0.36)+3);
                if (maxWidth<size*2 || bottom-y<size*2) continue;
                for (const width of new Set([maxWidth,Math.min(maxWidth,art.width*0.6)])) {
                    const measured = measureComicLetter(ctx,entry,size,width);
                    if (measured.lines.length>4 || measured.width>right-x || measured.height>bottom-y) continue;
                    for (const dx of new Set([0,0.5,1].map(factor=>Math.round((right-x-measured.width)*factor)))) {
                        for (const dy of new Set([0,0.5,1].map(factor=>Math.round((bottom-y-measured.height)*factor)))) {
                            const row = {...measured,x:x+dx,y:y+dy};
                            if (row.x+row.width>right || row.y+row.height>bottom) continue;
                            if (faces.some(face=>comicOverlap(row,face))) continue;
                            const area = row.width*row.height;
                            const body = bodies.reduce((total,box)=>total+comicOverlap(row,box)/area,0);
                            const prop = props.reduce((total,box)=>total+comicOverlap(row,box)/area,0);
                            if (body>0.16 || prop>0.1) continue;
                            const px = (row.x+row.width/2-art.x)/art.width;
                            const py = (row.y+row.height/2-art.y)/art.height;
                            const sx = entry.anchor.endsWith('r') ? 1-px : px;
                            const sy = entry.anchor.startsWith('b') ? 1-py : py;
                            const hint = entry.anchor==='auto' ? py*0.55+px*0.2 : (sx+sy)*0.8;
                            choices.push({...row,score:body*20+prop*32+hint+(ideal-size)*0.34+measured.lines.length*0.48});
                        }
                    }
                }
            }
        }
        const used = new Set();
        return choices.sort((a,b)=>a.score-b.score).filter(row=>{
            const key = [row.x,row.y,row.width,row.height].map(n=>Math.round(n/10)).join('/');
            if (used.has(key)) return false;
            used.add(key);
            return true;
        }).slice(0,48);
    });
    // Keep placements feasible for longer text and prefer normal reading order among valid arrangements.
    let layouts = [{rows:[],score:0}];
    for (const choices of candidates) {
        if (!choices.length) return null;
        const next = [];
        for (const layout of layouts) {
            for (const row of choices) {
                if (layout.rows.some(previous=>comicOverlap(row,previous))) continue;
                const last = layout.rows.at(-1);
                const backwards = last && (row.y+row.step<last.y ||
                    (Math.abs(row.y-last.y)<row.step && row.x+row.width/2<last.x+last.width/2));
                next.push({rows:[...layout.rows,row],score:layout.score+row.score+(backwards?1.6:0)});
            }
        }
        layouts = next.sort((a,b)=>a.score-b.score).slice(0,48);
        if (!layouts.length) return null;
    }
    return layouts[0].rows;
}

export function comicMarginLetters(ctx,frame,letters) {
    const entries = letters.filter(entry=>entry.text?.trim()).map(entry=>({...entry,text:entry.text.replace(/\s+/gu,' ')}));
    const pad = 8, gap = 3;
    let size = Math.min(33,comicSize(frame));
    let rows, height;
    do {
        rows = entries.map(entry=>measureComicLetter(ctx,entry,size,frame.width-50));
        height = rows.reduce((sum,row)=>sum+row.lines.length*row.step,0)+gap*Math.max(0,rows.length-1)+2*pad;
        if (height<=frame.height*0.45 || size<=17) break;
        size--;
    } while (true);
    let y = frame.y+frame.height-height+pad;
    rows = rows.map((row,i)=>{
        const right = entries[i].anchor.endsWith('r');
        const x = right ? frame.x+frame.width-row.width-10 : frame.x+10;
        const next = {...row,x,y:y-row.pad};
        y += row.lines.length*row.step+gap;
        return next;
    });
    return {height,rows};
}

export function paintComicLetters(ctx,rows) {
    if (!rows.length) return;
    ctx.save();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#000';
    ctx.lineJoin = 'round';
    for (const row of rows) {
        ctx.font = row.font;
        ctx.lineWidth = row.stroke;
        const x = row.x+row.width/2;
        let y = row.y+row.pad+row.step/2;
        for (const line of row.lines) {
            ctx.strokeText(line,x,y);
            ctx.fillText(line,x,y);
            y += row.step;
        }
    }
    ctx.restore();
}
