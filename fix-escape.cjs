const fs = require('fs');
const path = 'C:\\Users\\LENOVO\\Desktop\\Roboko platform\\src\\pages\\admin\\DashboardPage.tsx';
let content = fs.readFileSync(path, 'utf8');
content = content.replace('Sudden-death rounds have numbers > {match.roundFormat}', 'Sudden-death rounds have numbers {">"} {match.roundFormat}');
fs.writeFileSync(path, content);
console.log('Fixed');