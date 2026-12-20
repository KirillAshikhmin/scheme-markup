import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import * as model from "../src/model.js";
import { packProject } from "../src/projectFile.js";

// Отдельный Chrome-профиль, случайные порты, никаких общих вкладок.
// SCHEME_BROWSER_TESTS=1 node --test test/drawingSelection.browser.test.js
// При необходимости SCHEME_CHROME=/путь/к/chromium.
test("живой Чертёж: рамка, Ctrl/Cmd, общие свойства, перенос, Esc, панорама и история", {
  skip: process.env.SCHEME_BROWSER_TESTS !== "1", timeout: 120000,
}, async () => {
  const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
  const profile=await mkdtemp(join(tmpdir(),"drawing-selection-browser-"));
  const mime={".html":"text/html",".js":"text/javascript",".css":"text/css",".ttf":"font/ttf",".webmanifest":"application/manifest+json"};
  const server=createServer(async(req,res)=>{
    const path=resolve(root,"."+new URL(req.url,"http://localhost").pathname);
    if(!path.startsWith(root+sep)){res.writeHead(403).end();return;}
    try{res.setHeader("content-type",mime[extname(path)]||"application/octet-stream");res.end(await readFile(path));}
    catch{res.writeHead(404).end();}
  });
  let chrome,ws;
  const wait=(ms=160)=>new Promise(resolve=>setTimeout(resolve,ms));
  try {
    await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
    const port=server.address().port;
    const binary=process.env.SCHEME_CHROME || (process.platform==="darwin"?"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome":"chromium");
    chrome=spawn(binary,["--headless=new","--no-first-run","--no-default-browser-check",`--user-data-dir=${profile}`,"--remote-debugging-port=0","--remote-allow-origins=*","--window-size=1440,1000","about:blank"],{stdio:"ignore"});
    let launchError;
    chrome.on("error",error=>{launchError=error;});
    let debug;
    for(let i=0;i<100;i++){
      if(launchError)throw launchError;
      try{debug=Number((await readFile(join(profile,"DevToolsActivePort"),"utf8")).split("\n")[0]);if(debug)break;}catch{}
      await wait(80);
    }
    assert.ok(debug,"Chrome не открыл CDP");
    const target=await (await fetch(`http://127.0.0.1:${debug}/json/new?http://127.0.0.1:${port}/dist/index.html`,{method:"PUT"})).json();
    ws=new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
    let sequence=0;
    const pending=new Map(),exceptions=[];
    ws.onmessage=event=>{
      const message=JSON.parse(event.data);
      if(message.method==="Runtime.exceptionThrown")exceptions.push(message.params.exceptionDetails);
      if(message.id&&pending.has(message.id)){pending.get(message.id)(message);pending.delete(message.id);}
    };
    const send=(method,params={})=>new Promise((resolve,reject)=>{
      const id=++sequence;
      pending.set(id,message=>message.error?reject(new Error(JSON.stringify(message.error))):resolve(message.result));
      ws.send(JSON.stringify({id,method,params}));
    });
    const evaluate=async(expression)=>{
      const result=await send("Runtime.evaluate",{expression,awaitPromise:true,returnByValue:true});
      if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails));
      return result.result?.value;
    };
    const screenshot=async(path)=>{
      await evaluate(`document.querySelectorAll('.toast').forEach(node=>node.click())`);
      await wait(80);
      const result=await send("Page.captureScreenshot",{format:"png",fromSurface:true});
      await writeFile(path,Buffer.from(result.data,"base64"));
    };
    await send("Runtime.enable");
    for(let i=0;i<100;i++){if(await evaluate(`!!document.querySelector('button[title="Создать объект с пустой схемой и сразу начать чертить стены по сетке"]')`))break;await wait(80);}
    const clickButton=async(text)=>{
      const found=await evaluate(`(()=>{const buttons=[...document.querySelectorAll('.modal button'),...document.querySelectorAll('button')];const button=buttons.find(node=>node.offsetParent!==null&&node.textContent.trim()===${JSON.stringify(text)});if(!button)return false;button.click();return true;})()`);
      assert.ok(found,"Не найдена кнопка «"+text+"»");await wait();
    };
    const clickTitle=async(title)=>{
      assert.ok(await evaluate(`(()=>{const button=[...document.querySelectorAll('button')].find(node=>node.offsetParent!==null&&node.title.startsWith(${JSON.stringify(title)}));if(!button)return false;button.click();return true;})()`));await wait();
    };
    const mouse=(type,x,y,modifiers=0,clickCount=1)=>send("Input.dispatchMouseEvent",{type,x,y,button:type==="mouseMoved"?"none":"left",buttons:type==="mousePressed"?1:0,modifiers,clickCount});
    const click=async(x,y,modifiers=0,count=1)=>{await mouse("mouseMoved",x,y,modifiers);await mouse("mousePressed",x,y,modifiers,count);await mouse("mouseReleased",x,y,modifiers,count);await wait();};
    const startDrag=async(ax,ay,bx,by,modifiers=0)=>{await mouse("mouseMoved",ax,ay,modifiers);await mouse("mousePressed",ax,ay,modifiers);await send("Input.dispatchMouseEvent",{type:"mouseMoved",x:bx,y:by,button:"left",buttons:1,modifiers});await wait();};
    const drag=async(ax,ay,bx,by,modifiers=0)=>{await startDrag(ax,ay,bx,by,modifiers);await mouse("mouseReleased",bx,by,modifiers);await wait();};
    const key=async(key,code,modifiers=0)=>{await send("Input.dispatchKeyEvent",{type:"keyDown",key,code,modifiers});await send("Input.dispatchKeyEvent",{type:"keyUp",key,code,modifiers});await wait();};
    const selected=()=>evaluate(`[...document.querySelectorAll('.workshop__listPick[aria-pressed="true"]')].map(node=>({kind:node.dataset.kind,id:node.dataset.id,text:node.textContent}))`);
    const wallCount=()=>evaluate(`document.querySelectorAll('.workshop__listPick[data-kind="wall"]').length`);
    const setField=(name,value)=>evaluate(`(()=>{const input=document.querySelector('[data-drawing-property="${name}"]');if(!input)throw Error('Нет поля ${name}');input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const pixel=(x,y)=>evaluate(`(()=>{const canvas=document.querySelector('.workshop__canvas'),r=canvas.getBoundingClientRect(),k=canvas.width/r.width;return [...canvas.getContext('2d').getImageData(Math.round((${x}-r.left)*k),Math.round((${y}-r.top)*k),1,1).data];})()`);
    const dark=async(x,y)=>{const values=(await pixel(x,y)).slice(0,3);return values.every(value=>value<210);};

    await clickTitle("Создать объект с пустой схемой и сразу начать чертить стены по сетке");
    await wait(500);
    await clickTitle("Рисовать новое.");
    await click(430,300);await click(680,300);await click(680,510);await click(430,510,0,2);
    assert.equal(await wallCount(),3);
    await clickButton("Рамка");await drag(380,250,730,560);
    assert.equal((await selected()).length,3);
    await click(550,300,2);assert.equal((await selected()).length,2,"Ctrl исключает стену");
    await click(550,300,4);assert.equal((await selected()).length,3,"Cmd добавляет стену");
    await clickButton("Общие свойства");
    await setField("wall.thicknessMm","250");await clickButton("Применить к выбранным");
    assert.ok((await selected()).every(item=>item.text.includes("250 мм")));
    await key("z","KeyZ",2);assert.ok((await selected()).every(item=>item.text.includes("100 мм")));
    await key("Z","KeyZ",10);assert.ok((await selected()).every(item=>item.text.includes("250 мм")));

    assert.equal(await dark(500,300),true);
    await startDrag(550,300,600,350);
    await key("Escape","Escape");await mouse("mouseReleased",600,350);await wait();
    assert.equal(await dark(500,300),true,"Esc не фиксирует перенос");
    assert.equal((await selected()).length,3);
    await drag(550,300,600,350);
    assert.equal(await dark(500,300),false,"вся группа ушла с прежнего места");
    assert.equal(await dark(600,350),true,"предпросмотр сохранён на новом месте");
    await key("z","KeyZ",2);assert.equal(await dark(500,300),true,"один Undo возвращает всю группу");
    await key("Z","KeyZ",10);assert.equal(await dark(500,300),false);
    await key("z","KeyZ",2);

    await key("Delete","Delete");await clickButton("Удалить");
    assert.equal(await wallCount(),0);
    await key("z","KeyZ",2);assert.equal(await wallCount(),3,"один Undo возвращает удалённую группу");
    await key("Z","KeyZ",10);assert.equal(await wallCount(),0);
    await key("z","KeyZ",2);

    // Выделение и рамка не поглощают привычные жесты панорамы.
    await drag(800,600,840,640,8); // Shift
    assert.equal(await dark(540,340),true);
    await send("Input.dispatchKeyEvent",{type:"keyDown",key:" ",code:"Space"});
    await drag(800,600,840,640);
    await send("Input.dispatchKeyEvent",{type:"keyUp",key:" ",code:"Space"});
    assert.equal(await dark(580,380),true,"Space оставляет панорамирование");

    // Загрузка реального ZIP через ту же дверь, что у человека.
    const fixture = model.addScheme(model.createProject({name:"Смешанный выбор"}),{name:"Проверка"});
    const wall = model.addWall(fixture.project,{schemeId:fixture.scheme.id,aMm:{x:0,y:0},bMm:{x:6000,y:0},thicknessMm:100});
    const opening = model.addOpening(wall.project,{wallId:wall.wall.id,kind:"door",atMm:1000,widthMm:900,heightMm:2000});
    const thing = model.addSchemeObject(opening.project,{schemeId:fixture.scheme.id,catalogKey:"tv",atMm:{x:3000,y:2000},widthMm:1000,depthMm:200,heightMm:800});
    const blob = await packProject(thing.project,new Map(),{compress:false});
    const encoded=Buffer.from(await blob.arrayBuffer()).toString("base64");
    await evaluate(`(()=>{const bytes=Uint8Array.from(atob(${JSON.stringify(encoded)}),char=>char.charCodeAt(0));const transfer=new DataTransfer();transfer.items.add(new File([bytes],'drawing-selection.zip',{type:'application/zip'}));const picker=document.querySelector('.file__picker');picker.files=transfer.files;picker.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await wait(300);await clickButton("Новым объектом");await wait(400);
    await clickButton("Чертёж");
    const selectList=async(kind,modifiers=0)=>{
      assert.ok(await evaluate(`(()=>{const button=document.querySelector('.workshop__listPick[data-kind="${kind}"]');if(!button)return false;button.dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:${Boolean(modifiers&2)},metaKey:${Boolean(modifiers&4)}}));return true;})()`));await wait();
    };
    await selectList("wall");await selectList("opening",2);await selectList("object",4);
    assert.equal((await selected()).length,3,"выбор всех трёх пород через Ctrl/Cmd в списках");
    await screenshot("/tmp/scheme-drawing-selection-wide.png");
    await clickButton("Общие свойства");
    await screenshot("/tmp/scheme-drawing-selection-properties-wide.png");
    const kinds=await evaluate(`[...new Set([...document.querySelectorAll('[data-drawing-property]')].map(input=>input.dataset.drawingProperty.split('.')[0]))]`);
    assert.deepEqual(kinds,["wall","opening","object"]);
    await setField("wall.thicknessMm","300");await setField("opening.widthMm","7000");
    await clickButton("Применить к выбранным");
    assert.ok(await evaluate(`!!document.querySelector('.modal [data-drawing-property]')`),"ошибка оставляет форму открытой");
    assert.ok((await selected()).find(item=>item.kind==="wall").text.includes("100 мм"),"невалидная смешанная правка не меняет стену частично");
    await setField("opening.widthMm","1200");await setField("object.depthMm","350");
    await clickButton("Применить к выбранным");
    assert.ok((await selected()).find(item=>item.kind==="wall").text.includes("300 мм"));
    assert.ok((await selected()).find(item=>item.kind==="opening").text.includes("1200"));
    assert.ok((await selected()).find(item=>item.kind==="object").text.includes("350"));
    await key("z","KeyZ",2);
    assert.ok((await selected()).find(item=>item.kind==="wall").text.includes("100 мм"));
    assert.ok((await selected()).find(item=>item.kind==="opening").text.includes("900"));
    assert.ok((await selected()).find(item=>item.kind==="object").text.includes("200"));
    await key("Z","KeyZ",10);
    await selectList("object");
    assert.equal((await selected()).length,1,"обычный клик возвращает одиночную карточку вещи");
    assert.ok(await evaluate(`!!document.querySelector('.workshop__listItem.is-open .workshop__detail')`));

    await selectList("wall");await selectList("opening",2);await selectList("object",4);
    await clickButton("Общие свойства");
    await send("Emulation.setDeviceMetricsOverride",{width:800,height:600,deviceScaleFactor:1,mobile:false});await wait(300);
    await screenshot("/tmp/scheme-drawing-selection-properties-narrow.png");
    await clickButton("Отмена");
    const controls=await evaluate(`[...document.querySelectorAll('#panel-draw-tools button')].filter(node=>!node.hidden&&['Выделение','Рамка','Добавление'].includes(node.textContent.trim())).map(node=>({text:node.textContent,r:(()=>{const r=node.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom};})()}))`);
    assert.equal(controls.length,3);
    assert.ok(controls.every(({r})=>r.x>=0&&r.right<=800&&r.y>=0&&r.bottom<=600),"частые инструменты доступны в узком окне");
    assert.deepEqual(exceptions,[],"необработанных ошибок браузера нет");
  } finally {
    ws?.close();
    if(chrome?.pid){chrome.kill("SIGTERM");await Promise.race([new Promise(resolve=>chrome.once("exit",resolve)),wait(1500)]);}
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100});
  }
});
