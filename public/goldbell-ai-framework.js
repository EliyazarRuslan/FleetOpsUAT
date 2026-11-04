const roleData = {
      operational: {
        title: "Recommended: ChatGPT first, Gemini if work happens in Google Workspace",
        body: "Operational and customer-facing staff should use ChatGPT for drafting replies, explaining SOPs, translating, summarising customer issues, and turning rough notes into clear updates. Use Gemini when the work is inside Gmail, Docs, Sheets, Drive, or Meet.",
        useCases: [
          ["Customer", "Customer Update", "Convert workshop or service notes into a polite WhatsApp or email update."],
          ["Operations", "Daily Summary", "Summarise job status, pending cases, blockers, and next actions."],
          ["Learning", "SOP Explanation", "Ask AI to explain a process in simple terms, then verify against the actual SOP."]
        ]
      },
      mid: {
        title: "Recommended: ChatGPT plus Claude for Work",
        body: "Mid Management should use ChatGPT for fast daily productivity and Claude for deeper work such as policy review, process improvement, reports, coaching plans, and management papers.",
        useCases: [
          ["Reports", "Weekly Management Summary", "Turn notes and metrics into concise updates with risks and next actions."],
          ["Process", "Workflow Improvement", "Ask AI to identify bottlenecks, missing controls, and simplification opportunities."],
          ["People", "Coaching Guide", "Create coaching points, staff briefing notes, and training checklists."]
        ]
      },
      senior: {
        title: "Recommended: Claude for Work plus ChatGPT",
        body: "Senior Management and CEO users should use Claude for long-form strategic analysis, decision papers, and risk review. Use ChatGPT for executive summaries, speeches, scenario planning, and communication drafts.",
        useCases: [
          ["Strategy", "Decision Paper", "Compare options, assumptions, risks, trade-offs, and recommended decision paths."],
          ["Leadership", "Executive Communication", "Draft townhall notes, board updates, and leadership messages."],
          ["Risk", "Scenario Planning", "Explore operational, customer, financial, and people risks across options."]
        ]
      },
      meetings: {
        title: "Recommended: Gemini for Workspace or ChatGPT",
        body: "Meeting-heavy staff should use Gemini when meetings, emails, docs, and calendars live in Google Workspace. Use ChatGPT to clean notes, produce action items, draft follow-up emails, and prepare agendas.",
        useCases: [
          ["Before", "Agenda Builder", "Create a focused meeting agenda with decision points."],
          ["During", "Notes To Actions", "Convert meeting notes into owners, deadlines, and follow-up actions."],
          ["After", "Follow-Up Email", "Draft clear post-meeting updates for stakeholders."]
        ]
      }
    };

    function setRole(role) {
      const data = roleData[role];
      const recommendation = document.querySelector("#roleRecommendation");
      const useCases = document.querySelector("#roleUseCases");
      recommendation.innerHTML = `<h3>${data.title}</h3><p>${data.body}</p>`;
      useCases.innerHTML = data.useCases.map(([tag, title, body]) => `
        <article class="item">
          <span class="tag safe">${tag}</span>
          <h3>${title}</h3>
          <p>${body}</p>
        </article>
      `).join("");
      document.querySelectorAll("[data-role]").forEach((button) => {
        button.classList.toggle("active", button.dataset.role === role);
      });
    }

    document.querySelectorAll("[data-role]").forEach((button) => {
      button.addEventListener("click", () => setRole(button.dataset.role));
    });

    const useCaseData = {
      daily: [
        {
          tool: "ChatGPT",
          title: "Cooking Recipe",
          body: "Use AI to suggest meals from ingredients already at home.",
          prompt: "Context: I have chicken, eggs, rice, and vegetables. Role: Act as a home cooking assistant. Instruction: Suggest 3 simple dinner recipes. Target: Healthy, beginner-friendly, and ready within 30 minutes.",
          note: "Good for building everyday AI confidence."
        },
        {
          tool: "ChatGPT / Gemini",
          title: "Travel Itinerary",
          body: "Plan a weekend itinerary with budget, route, food options, and timing.",
          prompt: "Context: I am planning a 2-day family trip to Kuala Lumpur. Role: Act as a travel planner. Instruction: Build an itinerary. Target: Include timing, transport options, estimated budget, and rainy-day backup.",
          note: "Verify opening hours, ticket prices, and transport timing."
        },
        {
          tool: "ChatGPT",
          title: "Daily Plan Recommendation",
          body: "Turn a busy day into a practical time-blocked schedule.",
          prompt: "Context: I have work from 9am to 6pm, errands after work, and want 30 minutes for exercise. Role: Act as a productivity coach. Instruction: Plan my day. Target: Give a realistic schedule with priority tasks and buffer time.",
          note: "Useful for personal productivity and habit building."
        },
        {
          tool: "ChatGPT",
          title: "Diet Plan",
          body: "Get meal ideas aligned to goals, preferences, and budget.",
          prompt: "Context: I want simple lunch ideas with less sugar and more protein. Role: Act as a nutrition planning assistant. Instruction: Suggest a 5-day meal plan. Target: Affordable, easy to prepare, and suitable for office lunch.",
          note: "Not medical advice. For health conditions, consult a qualified professional."
        },
        {
          tool: "ChatGPT",
          title: "Workout Plan",
          body: "Create beginner, intermediate, or low-impact routines.",
          prompt: "Context: I am a beginner and can exercise 25 minutes, 3 times a week. Role: Act as a fitness coach. Instruction: Build a 4-week workout plan. Target: No gym equipment and include warm-up and safety notes.",
          note: "Stop if pain occurs and seek medical advice when needed."
        },
        {
          tool: "Gemini / ChatGPT",
          title: "MRT / Bus Timing",
          body: "Use AI to plan routes and compare options.",
          prompt: "Context: I need to travel from Jurong East to Changi Airport by 8.30am. Role: Act as a commute planner. Instruction: Suggest MRT and bus route options. Target: Show estimated duration and what I should verify live.",
          note: "Verify live timing in official transport apps, Google Maps, or MyTransport.SG."
        }
      ],
      operations: [
        {
          tool: "ChatGPT",
          title: "Customer Reply Draft",
          body: "Convert rough case notes into a polite customer update.",
          prompt: "Context: A customer is asking why repair is delayed and parts will arrive tomorrow. Role: Act as a customer service advisor. Instruction: Draft a professional update. Target: Short WhatsApp message with apology, status, and next step.",
          note: "Remove personal or confidential details before prompting."
        },
        {
          tool: "ChatGPT",
          title: "Technician Notes Summary",
          body: "Turn workshop notes into clear, customer-safe language.",
          prompt: "Context: These are rough technician notes from an inspection. Role: Act as a service operations assistant. Instruction: Summarise the issue, repair action, and pending items. Target: Simple language for customer service staff.",
          note: "Verify technical accuracy with the technician or SOP."
        },
        {
          tool: "ChatGPT / Claude",
          title: "SOP Checklist",
          body: "Convert a process description into step-by-step checks.",
          prompt: "Context: I have a process for vehicle handover. Role: Act as an operations quality manager. Instruction: Convert this process into a checklist. Target: Include owner, required evidence, and exception handling.",
          note: "Final SOPs must be approved by process owners."
        }
      ],
      excel: [
        {
          tool: "ChatGPT",
          title: "Excel Analysis",
          body: "Ask AI to review columns, identify trends, and suggest formulas or pivots.",
          prompt: "Context: I have monthly vehicle downtime data by branch, vehicle type, and reason code. Role: Act as a business analyst. Instruction: Analyse the data and identify key trends. Target: Provide findings, risks, and recommended Excel pivot tables.",
          note: "Remove personal or confidential data before upload."
        },
        {
          tool: "ChatGPT / Claude",
          title: "Convert Excel To Data Driven Report",
          body: "Turn spreadsheet findings into a data driven report for managers.",
          prompt: "Context: I have Excel data showing monthly jobs completed, pending jobs, and average turnaround time. Role: Act as a reporting analyst. Instruction: Convert this into a data driven report. Target: Executive summary, key charts, insights, and actions.",
          note: "Validate totals and formulas before sharing."
        },
        {
          tool: "ChatGPT / Gemini",
          title: "Dashboard Recommendation",
          body: "Generate dashboard layout ideas, KPI definitions, and chart suggestions.",
          prompt: "Context: I need a dashboard for fleet availability, downtime, job ageing, and branch performance. Role: Act as a dashboard designer. Instruction: Recommend dashboard sections and charts. Target: KPI list, chart type, filter options, and management questions answered.",
          note: "Use approved BI tools and source systems for final dashboards."
        },
        {
          tool: "Gemini",
          title: "Sheets Formula Help",
          body: "Use Gemini when data is already in Google Sheets.",
          prompt: "Context: I have a Google Sheet with branch, date, vehicle status, and downtime days. Role: Act as a spreadsheet expert. Instruction: Suggest formulas to calculate average downtime by branch. Target: Provide formula examples and explain each step.",
          note: "Check formulas on sample rows before applying widely."
        }
      ],
      meetingWork: [
        {
          tool: "Gemini / ChatGPT",
          title: "Meeting Action Tracker",
          body: "Turn meeting notes into owners, deadlines, and next steps.",
          prompt: "Context: These are my meeting notes. Role: Act as a project coordinator. Instruction: Extract decisions, action items, owners, and due dates. Target: Table format with risk and follow-up column.",
          note: "Confirm unclear owners and dates with attendees."
        },
        {
          tool: "ChatGPT",
          title: "Follow-Up Email",
          body: "Draft a concise meeting follow-up email.",
          prompt: "Context: We discussed vehicle readiness, pending parts, and branch escalations. Role: Act as a professional operations manager. Instruction: Draft a follow-up email. Target: Clear bullets, owners, deadlines, and polite tone.",
          note: "Review before sending externally."
        },
        {
          tool: "Gemini",
          title: "Agenda Preparation",
          body: "Prepare an agenda from email threads, documents, and previous minutes.",
          prompt: "Context: I need to prepare for a weekly operations meeting. Role: Act as a meeting facilitator. Instruction: Create an agenda using these topics. Target: 45-minute agenda with decisions needed and preparation notes.",
          note: "Works best when meetings and documents are in Workspace."
        }
      ],
      managerWork: [
        {
          tool: "Claude for Work",
          title: "Management Report Review",
          body: "Review a draft report for clarity, gaps, and executive usefulness.",
          prompt: "Context: This is my monthly operations report. Role: Act as a senior management advisor. Instruction: Review the report and identify missing insights. Target: Give improvement suggestions, stronger wording, and risk points.",
          note: "Best for longer management documents."
        },
        {
          tool: "ChatGPT / Claude",
          title: "Staff Coaching Plan",
          body: "Create coaching notes, development plans, and briefing points.",
          prompt: "Context: A team member needs improvement in customer follow-up and documentation. Role: Act as a people manager coach. Instruction: Build a coaching plan. Target: 30-day plan with behaviours, check-ins, and measurable outcomes.",
          note: "Do not include sensitive HR data in personal AI accounts."
        },
        {
          tool: "Claude for Work",
          title: "Decision Paper",
          body: "Compare options for process, vendor, system, or operating model decisions.",
          prompt: "Context: We are comparing two options to reduce vehicle downtime. Role: Act as a business strategy advisor. Instruction: Compare the options and recommend a decision. Target: Include assumptions, benefits, risks, cost considerations, and next steps.",
          note: "Use AI to support decisions, not to make the final decision."
        }
      ]
    };

    function setUseCase(category) {
      const explorer = document.querySelector("#useCaseExplorer");
      explorer.innerHTML = useCaseData[category].map((useCase) => `
        <article class="item">
          <span class="tag">${useCase.tool}</span>
          <h3>${useCase.title}</h3>
          <p>${useCase.body}</p>
          <p><strong>Prompt:</strong> ${useCase.prompt}</p>
          <p class="small"><strong>Note:</strong> ${useCase.note}</p>
        </article>
      `).join("");
      document.querySelectorAll("[data-use-case]").forEach((button) => {
        button.classList.toggle("active", button.dataset.useCase === category);
      });
    }

    document.querySelectorAll("[data-use-case]").forEach((button) => {
      button.addEventListener("click", () => setUseCase(button.dataset.useCase));
    });

    function valueOf(id) {
      return document.querySelector(id).value.trim();
    }

    function generatePrompt() {
      const context = valueOf("#promptContext") || "[Describe the background and relevant facts]";
      const role = valueOf("#promptRole") || "[AI role or expert perspective]";
      const instruction = valueOf("#promptInstruction") || "[Specific task to complete]";
      const target = valueOf("#promptTarget") || "[Output format, audience, tone, and length]";
      const prompt = [
        `Context: ${context}`,
        "",
        `Role: Act as a ${role}.`,
        "",
        `Instruction: ${instruction}.`,
        "",
        `Target: ${target}.`,
        "",
        "Before answering, ask clarifying questions if information is missing. State assumptions clearly. Keep the answer suitable for Goldbell business use."
      ].join("\n");
      document.querySelector("#promptOutput").textContent = prompt;
    }

    document.querySelector("#generatePrompt").addEventListener("click", generatePrompt);

    document.querySelector("#copyPrompt").addEventListener("click", async () => {
      const text = document.querySelector("#promptOutput").textContent;
      try {
        await navigator.clipboard.writeText(text);
        document.querySelector("#copyPrompt").textContent = "Copied";
        window.setTimeout(() => {
          document.querySelector("#copyPrompt").textContent = "Copy Prompt";
        }, 1200);
      } catch {
        document.querySelector("#copyPrompt").textContent = "Select And Copy";
      }
    });

    document.querySelector("#checkQuiz").addEventListener("click", () => {
      const answers = {
        quiz1: "b",
        quiz2: "b",
        quiz3: "b"
      };
      let score = 0;
      Object.entries(answers).forEach(([name, correct]) => {
        const selected = document.querySelector(`input[name="${name}"]:checked`);
        if (selected && selected.value === correct) {
          score += 1;
        }
      });
      const result = document.querySelector("#quizResult");
      result.textContent = `${score} / 3 correct. ${score === 3 ? "Good. The staff member understands the core AI safety rules." : "Review the do and do not checklist before using AI for work."}`;
    });
