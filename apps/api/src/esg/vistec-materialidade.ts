// Questionário de materialidade da VISTEC (7 públicos), transcrito do CSV enviado pela empresa (textos, públicos,
// focos, temas, dimensões e alternativas preservados). Usado pelo botão que cadastra o rascunho em Questionários.

export const VISTEC_MATERIALITY_TITLE = 'Questionário de Materialidade VISTEC – 7 Públicos';

export const VISTEC_MATERIALITY_SECTIONS = [
  {
    "key": "OPERACIONAL",
    "name": "Motoristas e colaboradores operacionais",
    "focus": "Segurança, saúde ocupacional, condições de trabalho e meio ambiente."
  },
  {
    "key": "CLIENTES",
    "name": "Clientes – Suzano",
    "focus": "Qualidade, segurança, desempenho socioambiental e atendimento contratual."
  },
  {
    "key": "PASSAGEIROS",
    "name": "Passageiros",
    "focus": "Segurança, conforto e qualidade do transporte."
  },
  {
    "key": "GESTAO",
    "name": "Gestores, supervisores e setor administrativo",
    "focus": "Gestão estratégica, impactos financeiros e desempenho ESG."
  },
  {
    "key": "FORNECEDORES",
    "name": "Fornecedores e prestadores de serviços",
    "focus": "Responsabilidade socioambiental e cadeia de fornecimento."
  },
  {
    "key": "SINDICATOS",
    "name": "Sindicatos e representantes dos trabalhadores",
    "focus": "Direitos trabalhistas e condições de trabalho."
  },
  {
    "key": "COMUNIDADE",
    "name": "Comunidade local",
    "focus": "Impactos ambientais e sociais das operações."
  }
];

export const VISTEC_MATERIALITY_QUESTIONS = [
  {
    "externalId": "OPERACIONAL-01",
    "sectionKey": "OPERACIONAL",
    "order": 1,
    "text": "Qual a importância da prevenção de acidentes de trânsito?",
    "topicCodes": [
      "S02"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "OPERACIONAL-02",
    "sectionKey": "OPERACIONAL",
    "order": 2,
    "text": "Qual a importância da manutenção preventiva dos veículos?",
    "topicCodes": [
      "G03"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "OPERACIONAL-03",
    "sectionKey": "OPERACIONAL",
    "order": 3,
    "text": "Qual a importância do controle da jornada de trabalho, fadiga e sonolência?",
    "topicCodes": [
      "S04",
      "S05"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "OPERACIONAL-04",
    "sectionKey": "OPERACIONAL",
    "order": 4,
    "text": "Qual a importância dos treinamentos de segurança e direção defensiva?",
    "topicCodes": [
      "S06"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "OPERACIONAL-05",
    "sectionKey": "OPERACIONAL",
    "order": 5,
    "text": "Qual a importância das condições de trabalho e dos alojamentos?",
    "topicCodes": [
      "S08"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "OPERACIONAL-06",
    "sectionKey": "OPERACIONAL",
    "order": 6,
    "text": "Qual a importância da saúde física e mental dos colaboradores?",
    "topicCodes": [
      "S09"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "OPERACIONAL-07",
    "sectionKey": "OPERACIONAL",
    "order": 7,
    "text": "Qual a importância da prevenção ao assédio e à discriminação?",
    "topicCodes": [
      "S11"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "OPERACIONAL-08",
    "sectionKey": "OPERACIONAL",
    "order": 8,
    "text": "Qual a importância da redução do consumo de combustível e das emissões atmosféricas?",
    "topicCodes": [
      "E02",
      "E08"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "CLIENTES-01",
    "sectionKey": "CLIENTES",
    "order": 1,
    "text": "Qual a importância da segurança dos motoristas e passageiros?",
    "topicCodes": [
      "S01"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "CLIENTES-02",
    "sectionKey": "CLIENTES",
    "order": 2,
    "text": "Qual a importância do cumprimento dos requisitos legais e contratuais?",
    "topicCodes": [
      "G01"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "CLIENTES-03",
    "sectionKey": "CLIENTES",
    "order": 3,
    "text": "Qual a importância da qualidade e pontualidade dos serviços?",
    "topicCodes": [
      "G15"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "CLIENTES-04",
    "sectionKey": "CLIENTES",
    "order": 4,
    "text": "Qual a importância do monitoramento e da telemetria dos veículos?",
    "topicCodes": [
      "G07"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "CLIENTES-05",
    "sectionKey": "CLIENTES",
    "order": 5,
    "text": "Qual a importância da redução das emissões de gases de efeito estufa?",
    "topicCodes": [
      "E01"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "CLIENTES-06",
    "sectionKey": "CLIENTES",
    "order": 6,
    "text": "Qual a importância da ética e da integridade empresarial?",
    "topicCodes": [
      "G05"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "CLIENTES-07",
    "sectionKey": "CLIENTES",
    "order": 7,
    "text": "Qual a importância da continuidade operacional?",
    "topicCodes": [
      "G09"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "CLIENTES-08",
    "sectionKey": "CLIENTES",
    "order": 8,
    "text": "Qual a importância da transparência dos indicadores de desempenho?",
    "topicCodes": [
      "G16"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "PASSAGEIROS-01",
    "sectionKey": "PASSAGEIROS",
    "order": 1,
    "text": "Qual a importância da segurança durante o transporte?",
    "topicCodes": [
      "S01"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "PASSAGEIROS-02",
    "sectionKey": "PASSAGEIROS",
    "order": 2,
    "text": "Qual a importância do conforto e bem-estar dos passageiros?",
    "topicCodes": [
      "S13"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "PASSAGEIROS-03",
    "sectionKey": "PASSAGEIROS",
    "order": 3,
    "text": "Qual a importância da pontualidade dos veículos?",
    "topicCodes": [
      "G15"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "PASSAGEIROS-04",
    "sectionKey": "PASSAGEIROS",
    "order": 4,
    "text": "Qual a importância das condições de conservação e manutenção dos veículos?",
    "topicCodes": [
      "G03"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "PASSAGEIROS-05",
    "sectionKey": "PASSAGEIROS",
    "order": 5,
    "text": "Qual a importância da capacitação dos motoristas?",
    "topicCodes": [
      "S06"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "PASSAGEIROS-06",
    "sectionKey": "PASSAGEIROS",
    "order": 6,
    "text": "Qual a importância do atendimento adequado em situações de emergência?",
    "topicCodes": [
      "G14"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "GESTAO-01",
    "sectionKey": "GESTAO",
    "order": 1,
    "text": "Qual a importância da gestão dos riscos operacionais?",
    "topicCodes": [
      "G02"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "GESTAO-02",
    "sectionKey": "GESTAO",
    "order": 2,
    "text": "Qual a importância da redução do consumo de combustíveis e dos custos operacionais?",
    "topicCodes": [
      "E02",
      "G10"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "GESTAO-03",
    "sectionKey": "GESTAO",
    "order": 3,
    "text": "Qual a importância da manutenção preventiva e da renovação da frota?",
    "topicCodes": [
      "G03",
      "E09"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "GESTAO-04",
    "sectionKey": "GESTAO",
    "order": 4,
    "text": "Qual a importância do cumprimento da legislação e dos requisitos contratuais?",
    "topicCodes": [
      "G01"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "GESTAO-05",
    "sectionKey": "GESTAO",
    "order": 5,
    "text": "Qual a importância da prevenção à corrupção e à fraude?",
    "topicCodes": [
      "G12"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "GESTAO-06",
    "sectionKey": "GESTAO",
    "order": 6,
    "text": "Qual a importância da gestão de fornecedores?",
    "topicCodes": [
      "G06"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "GESTAO-07",
    "sectionKey": "GESTAO",
    "order": 7,
    "text": "Qual a importância da redução das emissões atmosféricas?",
    "topicCodes": [
      "E08"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "GESTAO-08",
    "sectionKey": "GESTAO",
    "order": 8,
    "text": "Qual a importância da continuidade operacional?",
    "topicCodes": [
      "G09"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "GESTAO-09",
    "sectionKey": "GESTAO",
    "order": 9,
    "text": "Qual a importância da segurança da informação e da privacidade?",
    "topicCodes": [
      "G11"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "GESTAO-10",
    "sectionKey": "GESTAO",
    "order": 10,
    "text": "Qual a importância da saúde e segurança dos colaboradores?",
    "topicCodes": [
      "S03"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "FORNECEDORES-01",
    "sectionKey": "FORNECEDORES",
    "order": 1,
    "text": "Qual a importância do cumprimento dos requisitos legais e contratuais?",
    "topicCodes": [
      "G01"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "FORNECEDORES-02",
    "sectionKey": "FORNECEDORES",
    "order": 2,
    "text": "Qual a importância da ética nas relações comerciais?",
    "topicCodes": [
      "G05"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "FORNECEDORES-03",
    "sectionKey": "FORNECEDORES",
    "order": 3,
    "text": "Qual a importância da destinação adequada de resíduos, pneus, óleos e lubrificantes?",
    "topicCodes": [
      "E03",
      "E04",
      "E05"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "FORNECEDORES-04",
    "sectionKey": "FORNECEDORES",
    "order": 4,
    "text": "Qual a importância da qualidade dos produtos e serviços fornecidos?",
    "topicCodes": [
      "G06"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "FORNECEDORES-05",
    "sectionKey": "FORNECEDORES",
    "order": 5,
    "text": "Qual a importância do respeito aos direitos humanos e trabalhistas?",
    "topicCodes": [
      "S07"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "FORNECEDORES-06",
    "sectionKey": "FORNECEDORES",
    "order": 6,
    "text": "Qual a importância da adoção de práticas ambientalmente responsáveis?",
    "topicCodes": [],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "SINDICATOS-01",
    "sectionKey": "SINDICATOS",
    "order": 1,
    "text": "Qual a importância da liberdade de associação e negociação coletiva?",
    "topicCodes": [
      "S07"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "SINDICATOS-02",
    "sectionKey": "SINDICATOS",
    "order": 2,
    "text": "Qual a importância do controle da jornada de trabalho?",
    "topicCodes": [
      "S04"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "SINDICATOS-03",
    "sectionKey": "SINDICATOS",
    "order": 3,
    "text": "Qual a importância da remuneração e dos benefícios?",
    "topicCodes": [
      "S14"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "SINDICATOS-04",
    "sectionKey": "SINDICATOS",
    "order": 4,
    "text": "Qual a importância das condições de trabalho e dos alojamentos?",
    "topicCodes": [
      "S08"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "SINDICATOS-05",
    "sectionKey": "SINDICATOS",
    "order": 5,
    "text": "Qual a importância da saúde e segurança ocupacional?",
    "topicCodes": [
      "S03"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "SINDICATOS-06",
    "sectionKey": "SINDICATOS",
    "order": 6,
    "text": "Qual a importância da prevenção ao assédio e à discriminação?",
    "topicCodes": [
      "S11"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "SINDICATOS-07",
    "sectionKey": "SINDICATOS",
    "order": 7,
    "text": "Qual a importância da diversidade e inclusão?",
    "topicCodes": [
      "S10"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "COMUNIDADE-01",
    "sectionKey": "COMUNIDADE",
    "order": 1,
    "text": "Qual a importância da segurança no trânsito nas comunidades atendidas?",
    "topicCodes": [
      "S15"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "COMUNIDADE-02",
    "sectionKey": "COMUNIDADE",
    "order": 2,
    "text": "Qual a importância da redução das emissões atmosféricas?",
    "topicCodes": [
      "E08"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "COMUNIDADE-03",
    "sectionKey": "COMUNIDADE",
    "order": 3,
    "text": "Qual a importância da prevenção da contaminação do solo?",
    "topicCodes": [
      "E07"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "COMUNIDADE-04",
    "sectionKey": "COMUNIDADE",
    "order": 4,
    "text": "Qual a importância da destinação adequada de resíduos?",
    "topicCodes": [
      "E04"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  },
  {
    "externalId": "COMUNIDADE-05",
    "sectionKey": "COMUNIDADE",
    "order": 5,
    "text": "Qual a importância da geração de empregos locais?",
    "topicCodes": [
      "S12"
    ],
    "dimensions": [
      "IMPACTO",
      "FINANCEIRA"
    ],
    "options": [
      {
        "value": "1",
        "label": "Muito baixa"
      },
      {
        "value": "2",
        "label": "Baixa"
      },
      {
        "value": "3",
        "label": "Moderada"
      },
      {
        "value": "4",
        "label": "Alta"
      },
      {
        "value": "5",
        "label": "Crítica"
      },
      {
        "value": "NA",
        "label": "Não sei avaliar"
      }
    ],
    "required": true
  }
];
