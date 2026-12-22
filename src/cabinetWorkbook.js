import {strings} from "./strings.js";
import {cabinetOrder,cabinetTotals} from "./cabinetPurchase.js";
import {writeZip} from "./projectFile.js";

// Minimal SpreadsheetML. All project values are inline text or numbers.
// All expressions are fixed templates. User strings stay in cells.
const cabNS="http://schemas.openxmlformats.org/";
const cabSheetNS=cabNS+"spreadsheetml/2006/main";
const cabOffice=cabNS+"officeDocument/2006/relationships";
function cabXml(text){
  return String(text??"").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,"")
    .replace(/_x[\da-f]{4}_/gi,m=>"_x005F_"+m.slice(1))
    .replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
}
function cabSheetStyles(){
  const fonts=["22374B","FFFFFF","173C60","986016","145941"].map((color,i)=>
    '<font>'+(i&&i!==3?'<b/>':'')+'<sz val="'+(i===2?15:10)+'"/><color rgb="FF'+color+'"/><name val="Arial"/></font>');
  const fills=["203F5E","FFF0BD","E6F5ED","F1F5F9"].map(c=>'<fill><patternFill patternType="solid"><fgColor rgb="FF'+c+'"/></patternFill></fill>');
  const formats=[[0,0],[2,0],[1,2],[2,3,9],[4,4],[3,0],[0,5],[0,0,164],[4,4,164],[0,0,1],[0,0],[3,0]];
  const styles=formats.map(([font,fill,num=0],i)=>'<xf xfId="0" fontId="'+font+'" fillId="'+fill+'" borderId="'+(i===2?1:0)+'" numFmtId="'+num+'" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"'+(i===2?' horizontal="center"':'')+(i===1||i>=10?'':' wrapText="1"')+'/></xf>');
  return '<styleSheet xmlns="'+cabSheetNS+'"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.000"/></numFmts><fonts count="5">'+fonts.join("")+'</fonts>'+
    '<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+fills.join("")+
    '</fills><borders count="2"><border/><border><right style="thin"><color rgb="FFFFFFFF"/></right></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="'+styles.length+'">'+styles.join("")+
    '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
}

function cabWorksheet(title,report,extra,detail){
  const w=strings.cabinet;
  const widths=detail?[27,23,23,23,17,17,15,28,13]:[20,34,29,11,15,16,36,26,13];
  const rows=[];
  const row=(values,styles,height,formulas={})=>{
    const n=rows.length+2;
    const cells=values.map((v,i)=>{
      const start='<c r="'+String.fromCharCode(65+i)+n+'" s="'+(styles[i]||0)+'"';
      return typeof v==="number"?start+'>'+(formulas[i]?'<f>'+cabXml(formulas[i])+'</f>':'')+'<v>'+v+'</v></c>':
        start+' t="inlineStr"><is><t xml:space="preserve">'+cabXml(v)+'</t></is></c>';
    });
    rows.push('<row r="'+n+'" ht="'+height+'" customHeight="1">'+cells.join("")+'</row>');
  };
  row([detail?w.purchaseCuts:w.purchaseTitle],[1],27);
  row([title],[10],21);
  if(detail)row([w.purchaseCutsNote],[10],24);
  else{
    row([w.purchaseReserve,extra/100,w.purchaseHint],[0,3,10],29);
    row([w.purchaseLimit],[10],23);
    if(report.rows.some(r=>r.kind==="journal"))row([w.purchaseJournal],[10],23);
    for(const warning of report.warnings)row([warning],[11],22);
  }
  const header=rows.length+2;
  row(detail?w.purchaseCutHeader:w.purchaseHeader,Array(9).fill(2),30);
  const height=values=>Math.min(390,Math.max(2,...values.map((v,i)=>String(v).split("\n").reduce((n,s)=>n+Math.ceil(s.length/(widths[i]*.78)),0)))*16+5);
  if(detail){
    for(const cut of report.cuts)row(cut,[6,0,0,0,0,0,7,5,9],height(cut));
  }else for(const item of report.rows){
    const values=[...cabinetOrder(item,extra),item.part||""],n=rows.length+2;
    const formula={};
    if(item.part){
      const last=5+report.cuts.length,sheet="'"+w.purchaseCuts+"'!";
      const ids=sheet+"$I$6:$I$"+last,lengths=sheet+"$G$6:$G$"+last;
      formula[4]='IF(COUNTIFS('+ids+',I'+n+','+lengths+',">0")='+item.count+',SUMIF('+ids+',I'+n+','+lengths+'),"'+w.purchaseUnknown+'")';
      if(item.kind==="wire")formula[5]='IF(AND(ISNUMBER(E'+n+'),ISNUMBER($B$4),$B$4>=0,$B$4<=1),ROUNDUP(ROUND(E'+n+'*(1+$B$4),6),1),"'+w.purchaseUnknown+'")';
    }
    const metres=item.part||item.kind==="journal";
    row(values,[6,0,0,0,metres?7:9,metres?8:4,0,5,9],height(values),formula);
  }
  const last=rows.length+1;
  if(detail){
    const sum=report.cuts.reduce((n,c)=>n+Math.round(c[6]*1000),0)/1000;
    const range="G6:G"+last;
    row([w.purchaseTotal,"","","","","",sum],[2,2,2,2,2,2,8],27,{6:'IF(COUNT('+range+')='+report.cuts.length+',SUM('+range+'),"'+w.purchaseUnknown+'")'});
  }else{
    const totals=cabinetTotals(report,extra);
    if(totals.length)row([w.purchaseTotal,w.purchaseHeader[1],"",w.purchaseHeader[3],w.purchaseHeader[4],w.purchaseHeader[5]],Array(6).fill(2),30);
    for(const g of totals){
      const n=rows.length+2;
      const range=col=>col+(header+1)+":"+col+last;
      const match=col=>"--("+range(col)+"="+col+n+")";
      const terms=match("A")+","+(g.material?match("B")+",":"");
      const total=col=>'IF(SUMPRODUCT('+terms+'--ISNUMBER('+range(col)+'))='+g.count+',SUMPRODUCT('+terms+range(col)+'),"'+w.purchaseUnknown+'")';
      const values=[g.label,g.name,"",g.unit,g.base,g.buy];
      row(values,[6,0,0,0,g.material||g.kind==="wire"?7:9,g.kind==="wire"?8:4],height(values),{4:total("E"),5:total("F")});
    }
  }
  const cols=widths.map((width,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+width+'" customWidth="1"/>');
  return '<worksheet xmlns="'+cabSheetNS+'"><sheetPr><tabColor rgb="'+(detail?"FF6496AC":"FF203F5E")+'"/></sheetPr>'+
    '<sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane xSplit="2" ySplit="'+header+'" topLeftCell="C'+(header+1)+'" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>'+
    '<cols>'+cols.join("")+'</cols><sheetData>'+rows.join("")+'</sheetData><autoFilter ref="A'+header+':I'+last+'"/>'+
    (detail?"":'<dataValidations count="1"><dataValidation type="decimal" operator="between" showErrorMessage="1" sqref="B4"><formula1>0</formula1><formula2>1</formula2></dataValidation></dataValidations>')+'</worksheet>';
}

export async function cabinetWorkbook(title,report,extra){
  const w=strings.cabinet,names=[w.purchaseSheet];
  if(report.cuts.length)names.push(w.purchaseCuts);
  const files=[],put=(name,data)=>files.push({name,data});
  const rels=list=>'<Relationships xmlns="'+cabNS+'package/2006/relationships">'+list.map(([type,target],i)=>
    '<Relationship Id="rId'+(i+1)+'" Type="'+cabOffice+'/'+type+'" Target="'+target+'"/>').join("")+'</Relationships>';
  const links=names.map((s,i)=>["worksheet","worksheets/sheet"+(i+1)+".xml"]);
  const types=[["workbook.xml","sheet.main"],["styles.xml","styles"],...links.map(([kind,path])=>[path,kind])];
  put("[Content_Types].xml",'<Types xmlns="'+cabNS+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
    types.map(([path,kind])=>'<Override PartName="/xl/'+path+'" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.'+kind+'+xml"/>').join("")+'</Types>');
  put("_rels/.rels",rels([["officeDocument","xl/workbook.xml"]]));
  put("xl/_rels/workbook.xml.rels",rels([...links,["styles","styles.xml"]]));
  put("xl/workbook.xml",'<workbook xmlns="'+cabSheetNS+'" xmlns:r="'+cabOffice+'"><sheets>'+names.map((name,i)=>
    '<sheet name="'+name+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join("")+'</sheets><calcPr calcId="0" fullCalcOnLoad="1"/></workbook>');
  put("xl/styles.xml",cabSheetStyles());
  links.forEach(([,path],i)=>put("xl/"+path,cabWorksheet(title,report,extra,i)));
  return new Blob([await writeZip(files)],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}
