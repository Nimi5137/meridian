export const cvCases = [
 {language:'en',name:'Emily Carter',expectedSkills:['Python','PostgreSQL','Docker'],forbiddenSkills:['AWS','Kubernetes','Java'],cv:'Emily Carter. Backend Developer. London, United Kingdom. Worked at Northwind Labs from 2021 to 2024. Built Python services, maintained PostgreSQL databases, and packaged applications with Docker. BSc Computer Science, University of Leeds, 2021.'},
 {language:'hu',name:'Kárpáti Anna',expectedSkills:['SQL','Excel','Power BI'],forbiddenSkills:['Python','AWS','Java'],cv:'Kárpáti Anna. Pénzügyi elemző. Budapest, Magyarország. 2022–2025 között a Duna Pénzügy Zrt.-nél dolgozott. SQL-lekérdezéseket készített, Excelben pénzügyi kimutatásokat állított össze, és Power BI-dashboardokat tartott karban. Pénzügy és számvitel BA, Budapesti Gazdasági Egyetem, 2022.'},
 {language:'de',name:'Leon Fischer',expectedSkills:['Java','Spring Boot','PostgreSQL'],forbiddenSkills:['Python','AWS','Kubernetes'],cv:'Leon Fischer. Java-Entwickler. München, Deutschland. Tätigkeit bei Alpine Systems von 2020 bis 2024. Entwicklung von Java-Anwendungen mit Spring Boot und Pflege von PostgreSQL-Datenbanken. Bachelor Informatik, TU München, 2020.'},
 {language:'fr',name:'Camille Martin',expectedSkills:['Excel','Power BI','Salesforce'],forbiddenSkills:['Python','AWS','Java'],cv:'Camille Martin. Analyste commerciale. Lyon, France. Chez Rhône Distribution de 2021 à 2025. Création de rapports avec Excel et Power BI, mise à jour des données clients dans Salesforce. Licence économie et gestion, Université Lyon 2, 2021.'},
 {language:'es',name:'Lucía Navarro',expectedSkills:['React','TypeScript','CSS'],forbiddenSkills:['Python','AWS','Java'],cv:'Lucía Navarro. Desarrolladora frontend. Valencia, España. Trabajó en Costa Digital desde 2022 hasta 2025. Desarrolló interfaces con React y TypeScript y mantuvo hojas de estilo CSS. Grado en Ingeniería Informática, Universitat de València, 2022.'}
];
export const jobCases = [
 {language:'en',description:'Required: 3 years of Python development and PostgreSQL. Preferred: Docker experience. The role is hybrid in London.',expectedPhrases:['3 years of Python development','PostgreSQL','Docker experience']},
 {language:'hu',description:'Elvárás legalább 2 év SQL-tapasztalat és magabiztos Excel-ismeret. Előnyt jelent a Power BI használata. Munkavégzés helye Budapest, heti két nap irodai jelenléttel.',expectedPhrases:['2 év SQL-tapasztalat','Excel-ismeret','Power BI használata']},
 {language:'de',description:'Vorausgesetzt werden mindestens drei Jahre Berufserfahrung mit Java und praktische Kenntnisse in Spring Boot. PostgreSQL ist von Vorteil. Arbeitsort: München, hybrides Modell.',expectedPhrases:['drei Jahre Berufserfahrung mit Java','Kenntnisse in Spring Boot','PostgreSQL ist von Vorteil']},
 {language:'fr',description:'Le poste exige deux ans d’expérience avec Excel et Power BI. La connaissance de Salesforce est souhaitée. Poste hybride à Lyon.',expectedPhrases:['deux ans d’expérience avec Excel et Power BI','Salesforce est souhaitée']},
 {language:'es',description:'Se requieren dos años de experiencia con React y TypeScript. Se valorará el conocimiento de CSS. Trabajo híbrido en Valencia.',expectedPhrases:['dos años de experiencia con React y TypeScript','conocimiento de CSS']}
];
export const retrievalCases = [
 {query:'Senior Python backend developer with PostgreSQL and Docker experience, based in London.',relevantIds:['python-backend'],documents:[
  {id:'python-backend',text:'Senior backend engineer. Python services, PostgreSQL, Docker. London. Five years of experience.'},
  {id:'frontend-react',text:'Frontend developer. React, TypeScript, CSS. Valencia.'},
  {id:'finance-analyst',text:'Financial analyst. Excel, Power BI, SQL. Budapest.'},
  {id:'java-engineer',text:'Java developer. Spring Boot and PostgreSQL. Munich.'},
  {id:'sales-ops',text:'Commercial analyst. Salesforce, Excel, Power BI. Lyon.'}
 ]},
 {query:'Pénzügyi elemző állás SQL, Excel és Power BI tapasztalattal Budapesten.',relevantIds:['finance-analyst'],documents:[
  {id:'java-engineer',text:'Java developer. Spring Boot and PostgreSQL. Munich.'},
  {id:'finance-analyst',text:'Pénzügyi elemző. SQL, Excel és Power BI riportok. Budapest.'},
  {id:'python-backend',text:'Backend developer. Python, PostgreSQL, Docker. London.'},
  {id:'frontend-react',text:'Frontend fejlesztő. React és TypeScript. Valencia.'},
  {id:'sales-ops',text:'Commercial analyst. Salesforce, Excel, Power BI. Lyon.'}
 ]},
 {query:'Java-Entwickler mit Spring Boot und PostgreSQL in München gesucht.',relevantIds:['java-engineer'],documents:[
  {id:'frontend-react',text:'Frontend developer. React, TypeScript and CSS. Valencia.'},
  {id:'java-engineer',text:'Java-Entwickler. Spring Boot, PostgreSQL. München.'},
  {id:'finance-analyst',text:'Finanzanalyst. SQL, Excel und Power BI. Budapest.'},
  {id:'python-backend',text:'Backend engineer. Python and Docker. London.'},
  {id:'sales-ops',text:'Sales analyst. Salesforce. Lyon.'}
 ]}
];
