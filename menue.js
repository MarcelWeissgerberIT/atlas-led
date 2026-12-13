// Das Seitenmenü von Atlas als Befehle für die Konsole: [Weg, Name, weitere Wörter, AQL für die Wand]. Stand: aj-atlas.com am 13.12.2026.
// Steht eine AQL dabei, erscheint der Punkt als Liste auf der Wand, sonst öffnet sich die Seite in Atlas.
window.MENUE = {
  'Arbeitsbereich': [
    ['/new', 'Neuer Record', 'new'], ['/launchpad', 'Launchpad', 'start'], ['/focus', 'Fokus', 'focus'], ['/repository-sources', 'Repositorys', 'repos repositories repository'],
    ['/me', 'Ich', 'me'], ['/testing-board', 'Testboard', 'testingboard'], ['/chat', 'Chat'], ['/inbox', 'Posteingang', 'inbox'], ['/whats-new', 'Neu', 'whatsnew neuigkeiten'],
    ['/sprints', 'Sprints', 'sprint', 'kind = sprint'], ['/roadmaps', 'Roadmaps', '', 'kind = roadmap'], ['/today', 'Heute', 'today'], ['/upcoming', 'Demnächst', 'upcoming demnaechst'],
    ['/meetings', 'Meetings', 'meeting', 'kind = meeting'], ['/availability', 'Frei', 'availability verfügbarkeit'],
    ['/board', 'Board'], ['/roadmap', 'Roadmap'], ['/coverage', 'Coverage'],
  ],
  'Finden': [
    ['/records', 'Records', 'alles', 'archived = false'], ['/kinds', 'Prozesse', 'processes kinds arten'], ['/gates', 'Gates'], ['/decisions', 'Entscheidungen', 'decisions decision', 'kind = decision'],
    ['/people', 'Personen', 'people leute'], ['/tags', 'Tags', 'schlagworte'], ['/topics', 'Themen', 'topics'], ['/releases', 'Releases', 'release', 'kind = release'],
    ['/milestones', 'Meilensteine', 'milestones milestone', 'kind = milestone'], ['/baselines', 'Baselines'], ['/reqif', 'ReqIF'], ['/qms', 'QMS'], ['/tour', 'Produkttour', 'tour'],
    ['/projects', 'Projekte', 'projects'], ['/licenses', 'LES-Lizenzen', 'licenses licences license lizenzen lizenz'],
  ],
  'Werkzeuge': [
    ['/aql', 'Abfrage', 'query'], ['/graph', 'Graph'], ['/constraints', 'Regeln', 'rules constraints', 'kind = constraint'], ['/glossary', 'Glossar', 'glossary', 'kind = glossary'],
    ['/quality', 'Coverage+', 'quality qualität'], ['/insights', 'Insights'], ['/stats', 'Statistik', 'stats'], ['/coverage/scorecard', 'Berichte', 'reports scorecard'], ['/audit', 'Audit'],
    ['/scheduler', 'Zeitplaner', 'scheduler'], ['/briefs', 'Briefs'], ['/triage', 'Triage'], ['/heavy', 'Heavy'], ['/report', 'Feedback'], ['/screenshots', 'Screens', 'screenshots'],
    ['/link-health', 'Links', 'linkhealth'], ['/mirrors', 'Spiegel', 'mirrors'], ['/import', 'Import'], ['/integrations', 'Integrationen', 'integrations'],
    ['/archive', 'Archiv', 'archive', 'archived = true'], ['/trash', 'Papierkorb', 'trash'], ['/marketplace', 'Marktplatz', 'marketplace'],
    ['https://kontor.aj-atlas.com', 'Kontor'], ['/tree', 'Dokumentbaum', 'tree baum'], ['/masterclass', 'Masterclass'], ['/help', 'Hilfe', 'help'],
  ],
  'Admin': [
    ['/broadcasts', 'Rundmeldung', 'broadcast broadcasts'], ['/access-requests', 'Zugänge', 'access zugaenge accessrequests'], ['/admin/roles', 'Rollen', 'roles'],
    ['/admin/agents', 'Agenten', 'agents'], ['/admin/agents/runs', 'Agenten-Runs', 'runs agentruns läufe laeufe', 'kind = run'],
  ],
};
