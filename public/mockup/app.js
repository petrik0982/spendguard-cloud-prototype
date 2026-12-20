const ranges = {
  7: {labels:['Mon','Tue','Wed','Thu','Fri','Sat','Sun'], values:[320,480,390,690,520,810,740]},
  30:{labels:['Nov 21','Nov 24','Nov 27','Nov 30','Dec 3','Dec 6','Dec 9','Dec 12','Dec 15','Dec 18','Dec 20'],values:[210,350,280,510,420,620,490,760,640,880,740]},
  90:{labels:['Sep 22','Oct 1','Oct 10','Oct 19','Oct 28','Nov 6','Nov 15','Nov 24','Dec 3','Dec 12','Dec 20'],values:[180,260,340,300,470,390,560,510,690,820,740]}
};
function drawChart(range=7){
  const {labels,values}=ranges[range], w=760, top=10, bottom=230, max=1000, step=w/(values.length-1);
  const pts=values.map((v,i)=>[i*step,bottom-(v/max)*(bottom-top)]);
  const line=pts.map((p,i)=>(i?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1)).join(' ');
  document.querySelector('#line-path').setAttribute('d',line);
  document.querySelector('#area-path').setAttribute('d',line+` L ${w} ${bottom} L 0 ${bottom} Z`);
  document.querySelector('#xlabels').innerHTML=labels.map(x=>`<span>${x}</span>`).join('');
}
document.querySelectorAll('[data-range]').forEach(b=>b.addEventListener('click',()=>{
  document.querySelectorAll('[data-range]').forEach(x=>x.classList.remove('selected'));
  b.classList.add('selected');drawChart(Number(b.dataset.range));
}));
drawChart();
