-- Populate Deepak Bagada's cv_data from 1. Deepak Bagada.pdf with AI Agent & Automation Development added.

update public.staff
set
  personal_email = coalesce(nullif(trim(personal_email), ''), 'deeepakbagada25@gmail.com'),
  mobile = coalesce(nullif(trim(mobile), ''), '+91 70161 79234'),
  cv_data = $cv${
    "name": "Deepak Bagada",
    "address": "Junagadh, Gujarat, India",
    "cityStateZip": "Junagadh, Gujarat, India",
    "phone": "+91 70161 79234 / +91 82384 53080",
    "email": "deeepakbagada25@gmail.com",
    "linkedIn": "Deepak Bagada",
    "objective": "Motivated and skilled Web Developer, Digital Marketer, and AI Agent & Automation Developer with expertise in creating responsive websites, building intelligent AI agent workflows, and running result-driven digital marketing campaigns. Seeking to leverage my technical, automation, and creative skills in a challenging role that bridges technology, AI automation, and marketing.",
    "education": [
      {
        "degreeTitle": "BCA, MSc (IT & CA)",
        "institutionName": "Saurashtra University",
        "datesAttended": "2018 - 2023",
        "relevantCoursework": "",
        "thesisProjectTitle": ""
      }
    ],
    "experience": [
      {
        "jobTitle": "Web Designer, Social Media Expert & AI Automation Developer",
        "companyName": "Topclues Solutions",
        "cityState": "Topclues Solutions - Junagadh, Gujarat",
        "datesOfEmployment": "2023 to present",
        "responsibilities": [
          "Designing and managing client websites",
          "Running social media & digital ad campaigns, SEO optimization and content strategies",
          "Building AI agents and end-to-end workflow automation systems"
        ]
      }
    ],
    "skills": "Skilled in web development (HTML, CSS, PHP), frameworks like Laravel, WordPress, SEO, social media ads, AI Agent Development, and Workflow Automation Development. Strong in digital marketing, web design, and building automated business pipelines.",
    "certifications": [
      {
        "certificationName": "Google Fundamentals of Digital Marketing",
        "issuingOrganization": "-",
        "date": "2023"
      }
    ],
    "projects": [
      {
        "projectTitle": "Responsive Web Portfolio",
        "description": "Designed a fully responsive portfolio website to showcase digital marketing and web development skills. Optimized for SEO and mobile performance."
      },
      {
        "projectTitle": "AI Agent & Business Automation Workflows",
        "description": "Developed custom AI agents and automated business workflows to streamline operations, lead handling, reporting, and client communication."
      }
    ],
    "referencesText": "Available upon request."
  }$cv$::jsonb,
  updated_at = now()
where lower(google_email) = 'dbagada910@gmail.com'
   or lower(full_name) = 'deepak bagada';
