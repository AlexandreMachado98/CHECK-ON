// Questionário inicial do Censo de Diversidade e Inclusão – VISTEC 2027, transcrito do CSV enviado pela empresa
// (textos e alternativas preservados). Usado só pelo botão "Cadastrar modelo VISTEC 2027", que cria um rascunho.

export const VISTEC_2027_TITLE = 'Censo de Diversidade e Inclusão – VISTEC 2027';
export const VISTEC_2027_YEAR = 2027;

export const VISTEC_2027_QUESTIONS = [
  {
    "externalId": "CD01",
    "section": "PERFIL",
    "order": 1,
    "text": "Qual é sua faixa etária?",
    "type": "UNICA",
    "options": [
      "Menor de 18 anos",
      "18 a 24 anos",
      "25 a 34 anos",
      "35 a 44 anos",
      "45 a 54 anos",
      "55 a 59 anos",
      "60 anos ou mais",
      "Prefiro não responder"
    ],
    "required": false,
    "indicator": "FAIXA_ETARIA"
  },
  {
    "externalId": "CD02",
    "section": "PERFIL",
    "order": 2,
    "text": "Com qual gênero você se identifica?",
    "type": "UNICA",
    "options": [
      "Masculino",
      "Feminino",
      "Não binário",
      "Outra identidade de gênero",
      "Prefiro não responder"
    ],
    "required": false,
    "indicator": "GENERO"
  },
  {
    "externalId": "CD03",
    "section": "PERFIL",
    "order": 3,
    "text": "Como você se autodeclara em relação à sua cor ou raça?",
    "type": "UNICA",
    "options": [
      "Branca",
      "Preta",
      "Parda",
      "Amarela",
      "Indígena",
      "Prefiro não responder"
    ],
    "required": false,
    "indicator": "COR_RACA"
  },
  {
    "externalId": "CD04",
    "section": "PERFIL",
    "order": 4,
    "text": "Você se considera uma pessoa com deficiência (PcD)?",
    "type": "UNICA",
    "options": [
      "Sim",
      "Não",
      "Prefiro não responder"
    ],
    "required": false,
    "indicator": "PCD"
  },
  {
    "externalId": "CD05",
    "section": "PERFIL",
    "order": 5,
    "text": "Qual é seu nível de escolaridade?",
    "type": "UNICA",
    "options": [
      "Ensino fundamental incompleto",
      "Ensino fundamental completo",
      "Ensino médio incompleto",
      "Ensino médio completo",
      "Ensino técnico",
      "Ensino superior incompleto",
      "Ensino superior completo",
      "Pós-graduação",
      "Prefiro não responder"
    ],
    "required": false,
    "indicator": "ESCOLARIDADE"
  },
  {
    "externalId": "CD06",
    "section": "PERFIL",
    "order": 6,
    "text": "Em qual área você atua na empresa?",
    "type": "UNICA",
    "options": [
      "Operacional / motorista",
      "Administrativo",
      "Manutenção",
      "Segurança do Trabalho",
      "Gestão, liderança ou supervisão",
      "Outra área",
      "Prefiro não responder"
    ],
    "required": false,
    "indicator": "AREA"
  },
  {
    "externalId": "CD07",
    "section": "PERFIL",
    "order": 7,
    "text": "Você ocupa atualmente algum cargo de liderança?",
    "type": "UNICA",
    "options": [
      "Sim",
      "Não",
      "Prefiro não responder"
    ],
    "required": false,
    "indicator": "LIDERANCA"
  },
  {
    "externalId": "CD08",
    "section": "INCLUSAO",
    "order": 8,
    "text": "Você considera que a empresa oferece igualdade de oportunidades aos colaboradores, independentemente de suas características pessoais?",
    "type": "UNICA",
    "options": [
      "Concordo totalmente",
      "Concordo parcialmente",
      "Nem concordo nem discordo",
      "Discordo parcialmente",
      "Discordo totalmente",
      "Prefiro não responder"
    ],
    "required": false,
    "indicator": "IGUALDADE"
  },
  {
    "externalId": "CD09",
    "section": "INCLUSAO",
    "order": 9,
    "text": "Você considera o ambiente de trabalho respeitoso e inclusivo?",
    "type": "UNICA",
    "options": [
      "Concordo totalmente",
      "Concordo parcialmente",
      "Nem concordo nem discordo",
      "Discordo parcialmente",
      "Discordo totalmente",
      "Prefiro não responder"
    ],
    "required": false,
    "indicator": "INCLUSAO"
  },
  {
    "externalId": "CD10",
    "section": "INCLUSAO",
    "order": 10,
    "text": "Você já presenciou ou sofreu alguma situação de preconceito ou discriminação no ambiente de trabalho da empresa?",
    "type": "UNICA",
    "options": [
      "Sim",
      "Não",
      "Prefiro não responder"
    ],
    "required": false,
    "indicator": "DISCRIMINACAO"
  },
  {
    "externalId": "CD11",
    "section": "INCLUSAO",
    "order": 11,
    "text": "Você conhece os canais disponíveis na empresa para comunicar situações de assédio, preconceito ou discriminação?",
    "type": "UNICA",
    "options": [
      "Sim",
      "Não",
      "Tenho conhecimento parcial",
      "Prefiro não responder"
    ],
    "required": false,
    "indicator": "CANAIS"
  },
  {
    "externalId": "CD12",
    "section": "MELHORIAS",
    "order": 12,
    "text": "Quais ações você considera importantes para melhorar a diversidade e a inclusão na empresa?",
    "type": "MULTIPLA",
    "options": [
      "Treinamentos de conscientização",
      "Campanhas de respeito e inclusão",
      "Igualdade de oportunidades profissionais",
      "Melhoria da acessibilidade",
      "Fortalecimento dos canais de denúncia",
      "Desenvolvimento de lideranças inclusivas",
      "Nenhuma melhoria específica",
      "Prefiro não responder"
    ],
    "required": false,
    "indicator": "MELHORIAS"
  }
] as const;
