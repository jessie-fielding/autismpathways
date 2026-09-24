export type EvaluatorType = 'inperson' | 'telehealth' | 'both';

export type Evaluator = {
  id: string;
  state: string;
  name: string;
  detail: string;
  type: EvaluatorType;
  tags: string[];
  phone: string | null;
  url: string | null;
  county?: string;
  last_verified?: string;
  // For NATIONAL telehealth providers: the state codes they actually serve.
  // Omit (undefined) to mean "available in every state."
  coverage?: string[];
};

export const EVALUATORS: Evaluator[] = [
  /* ── Alabama ── */
  { id: 'al_uab', state: 'AL', name: 'UAB Civitan-Sparks Clinics', detail: 'Birmingham, AL. University-based comprehensive autism evaluations for children and adults.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '205-934-5471', url: 'https://www.uab.edu/civitan' },

  /* ── Alaska ── */
  { id: 'ak_anmc', state: 'AK', name: 'Alaska Native Medical Center — Developmental Pediatrics', detail: 'Anchorage, AK. Primary developmental evaluation center for Alaska families. Accepts Medicaid.', type: 'inperson', tags: ['All ages', 'Medicaid-accepted', 'Hospital-based'], phone: '907-563-2662', url: 'https://www.anthc.org' },
  { id: 'ak_telehealth', state: 'AK', name: 'Nationwide Children\'s — Telehealth for Alaska', detail: 'Ohio-based, AK-licensed telehealth. Serves remote Alaska communities with limited local access.', type: 'telehealth', tags: ['Telehealth', 'Remote-friendly', 'ADOS-2', 'Ages 2+'], phone: '614-722-2000', url: 'https://www.nationwidechildrens.org' },

  /* ── Arizona ── */
  { id: 'az_pcw', state: 'AZ', name: 'Phoenix Children\'s — Developmental & Behavioral Pediatrics', detail: 'Phoenix, AZ. Comprehensive autism evaluations with multidisciplinary teams.', type: 'inperson', tags: ['All ages', 'Multidisciplinary', 'ADOS-2', 'School-accepted'], phone: '602-933-0920', url: 'https://www.phoenixchildrens.org' },
  { id: 'az_uofa', state: 'AZ', name: 'University of Arizona — SARRC', detail: 'Phoenix, AZ. Southwest Autism Research & Resource Center. Evaluations and early intervention.', type: 'inperson', tags: ['All ages', 'Research-backed', 'Early intervention', 'School-accepted'], phone: '602-340-8717', url: 'https://www.autismcenter.org' },

  /* ── Arkansas ── */
  { id: 'ar_uams', state: 'AR', name: 'UAMS Arkansas Children\'s Hospital — Developmental Pediatrics', detail: 'Little Rock, AR. State\'s primary children\'s hospital with autism diagnostic services.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'ADOS-2', 'School-accepted'], phone: '501-364-1100', url: 'https://www.archildrens.org' },

  /* ── California ── */
  { id: 'ca_chla', state: 'CA', name: 'Children\'s Hospital LA — Developmental-Behavioral Pediatrics', detail: 'Los Angeles, CA. One of the nation\'s top children\'s hospitals with comprehensive autism evaluations.', type: 'inperson', tags: ['All ages', 'Nationally ranked', 'ADOS-2', 'School-accepted'], phone: '323-361-2153', url: 'https://www.chla.org' },
  { id: 'ca_ucsf', state: 'CA', name: 'UCSF Child & Adolescent Psychiatry — Autism Program', detail: 'San Francisco, CA. University-based program with research-backed evaluation protocols.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '415-476-7000', url: 'https://www.ucsf.edu' },
  { id: 'ca_stanford', state: 'CA', name: 'Stanford Children\'s — Autism and Developmental Medicine', detail: 'Palo Alto, CA. World-class evaluation center. Longer waits but highly comprehensive.', type: 'inperson', tags: ['All ages', 'World-class', 'ADOS-2', 'ADI-R', 'School-accepted'], phone: '650-723-5070', url: 'https://www.stanfordchildrens.org' },
  { id: 'ca_telehealth', state: 'CA', name: 'Cortica — Telehealth Autism Diagnostics', detail: 'California-based telehealth. Fast scheduling, ADOS-2 certified evaluators, reports accepted statewide.', type: 'telehealth', tags: ['Telehealth', 'Fast scheduling', 'ADOS-2', 'CA-statewide'], phone: '844-426-7842', url: 'https://www.corticacare.com' },

  /* ── Colorado ── */
  { id: 'co_childrens', state: 'CO', name: 'Children\'s Hospital Colorado — Autism & Developmental Medicine', detail: 'Aurora, CO. Comprehensive autism evaluations for children of all ages by a multidisciplinary team.', type: 'inperson', tags: ['All ages', 'Multidisciplinary', 'ADOS-2', 'School-accepted'], phone: '720-777-6200', url: 'https://www.childrenscolorado.org/doctors-and-departments/departments/developmental-pediatrics/' },
  { id: 'co_jfk', state: 'CO', name: 'JFK Partners — University of Colorado', detail: 'Aurora, CO. University-affiliated center specializing in developmental disabilities and autism evaluations.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'DD evaluations', 'School-accepted'], phone: '303-724-7727', url: 'https://medschool.cuanschutz.edu/jfk-partners' },

  /* ── Connecticut ── */
  { id: 'ct_yale', state: 'CT', name: 'Yale Child Study Center — Autism Program', detail: 'New Haven, CT. World-renowned autism research and evaluation center.', type: 'inperson', tags: ['All ages', 'World-class', 'ADOS-2', 'ADI-R', 'School-accepted'], phone: '203-785-2540', url: 'https://childstudycenter.yale.edu' },
  { id: 'ct_ccmc', state: 'CT', name: 'Connecticut Children\'s — Developmental & Behavioral Pediatrics', detail: 'Hartford, CT. Statewide children\'s hospital with comprehensive autism evaluation services.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'ADOS-2', 'School-accepted'], phone: '860-837-5680', url: 'https://www.connecticutchildrens.org' },

  /* ── Delaware ── */
  { id: 'de_ai_dupont', state: 'DE', name: 'AI duPont Hospital — Autism Evaluation Program', detail: 'Wilmington, DE. The primary hospital-based autism evaluation program in Delaware. Accepts most major insurances.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'Insurance-friendly', 'School-accepted'], phone: '302-651-4000', url: 'https://www.nemours.org/services/autism.html' },

  /* ── Florida ── */
  { id: 'fl_usf', state: 'FL', name: 'USF Autism & Neurodevelopmental Disabilities Program', detail: 'Tampa, FL. University-based program with comprehensive evaluations and research-backed protocols.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'School-accepted', 'ADOS-2'], phone: '813-974-2733', url: 'https://hscweb3.hsc.usf.edu/health/publichealth/autism/' },
  { id: 'fl_nicklaus', state: 'FL', name: 'Nicklaus Children\'s Hospital — Autism Center', detail: 'Miami, FL. Full diagnostic evaluations including psychology, speech, and OT components.', type: 'inperson', tags: ['All ages', 'Multidisciplinary', 'Spanish-speaking staff', 'School-accepted'], phone: '786-624-2111', url: 'https://www.nicklauschildrens.org/centers-and-programs/autism-center' },

  /* ── Georgia ── */
  { id: 'ga_marcus', state: 'GA', name: 'Marcus Autism Center', detail: 'Atlanta, GA. One of the largest autism centers in the US. Comprehensive evaluations with relatively short wait times.', type: 'inperson', tags: ['All ages', 'Nationally ranked', 'ADOS-2', 'ADI-R', 'School-accepted'], phone: '404-785-9400', url: 'https://www.marcus.org' },
  { id: 'ga_choa', state: 'GA', name: 'Children\'s Healthcare of Atlanta — Autism Center', detail: 'Atlanta, GA. Hospital-based evaluations with multidisciplinary teams. Multiple metro Atlanta locations.', type: 'inperson', tags: ['All ages', 'Multidisciplinary', 'ADOS-2', 'School-accepted'], phone: '404-785-5437', url: 'https://www.choa.org' },

  /* ── Hawaii ── */
  { id: 'hi_kapiolani', state: 'HI', name: 'Kapiolani Medical Center — Developmental Pediatrics', detail: 'Honolulu, HI. Hawaii\'s primary children\'s hospital with autism diagnostic services.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'ADOS-2', 'School-accepted'], phone: '808-983-6000', url: 'https://www.kapiolani.org' },

  /* ── Idaho ── */
  { id: 'id_slch', state: 'ID', name: 'St. Luke\'s Children\'s — Developmental Pediatrics', detail: 'Boise, ID. Primary developmental evaluation center for Idaho families.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'ADOS-2', 'School-accepted'], phone: '208-381-2222', url: 'https://www.stlukesonline.org' },

  /* ── Illinois ── */
  { id: 'il_lurie', state: 'IL', name: 'Lurie Children\'s Hospital — Developmental-Behavioral Pediatrics', detail: 'Chicago, IL. One of the nation\'s top children\'s hospitals. Comprehensive autism evaluations.', type: 'inperson', tags: ['All ages', 'Nationally ranked', 'ADOS-2', 'School-accepted'], phone: '312-227-4000', url: 'https://www.luriechildrens.org' },
  { id: 'il_uchicago', state: 'IL', name: 'UChicago Medicine — Developmental Pediatrics', detail: 'Chicago, IL. University-based evaluations with research-backed protocols.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '773-702-6808', url: 'https://www.uchicagomedicine.org' },

  /* ── Indiana ── */
  { id: 'in_riley', state: 'IN', name: 'Riley Children\'s Health — Developmental Pediatrics', detail: 'Indianapolis, IN. Indiana\'s flagship children\'s hospital with comprehensive autism evaluations.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'ADOS-2', 'School-accepted'], phone: '317-944-5000', url: 'https://www.rileychildrens.org' },

  /* ── Iowa ── */
  { id: 'ia_uiowa', state: 'IA', name: 'University of Iowa Stead Family Children\'s Hospital', detail: 'Iowa City, IA. University-based comprehensive developmental and autism evaluations.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '319-356-2229', url: 'https://uichildrens.org' },

  /* ── Kansas ── */
  { id: 'ks_ku', state: 'KS', name: 'KU Medical Center — Developmental Pediatrics', detail: 'Kansas City, KS. University-based autism evaluations with comprehensive multidisciplinary teams.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '913-588-6300', url: 'https://www.kumc.edu' },

  /* ── Kentucky ── */
  { id: 'ky_norton', state: 'KY', name: 'Norton Children\'s — Developmental Pediatrics', detail: 'Louisville, KY. Comprehensive autism evaluations at Kentucky\'s leading children\'s hospital.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'ADOS-2', 'School-accepted'], phone: '502-629-8000', url: 'https://nortonchildrens.com' },

  /* ── Louisiana ── */
  { id: 'la_tulane', state: 'LA', name: 'Tulane University — Autism & Developmental Medicine', detail: 'New Orleans, LA. University-based comprehensive autism evaluations.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '504-988-5601', url: 'https://www.tulane.edu' },

  /* ── Maine ── */
  { id: 'me_mmc', state: 'ME', name: 'Maine Medical Center — Developmental Pediatrics', detail: 'Portland, ME. Maine\'s primary developmental evaluation center. Accepts MaineCare.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'MaineCare-accepted', 'School-accepted'], phone: '207-662-0111', url: 'https://www.mainehealth.org' },

  /* ── Maryland ── */
  { id: 'md_kennedy_krieger', state: 'MD', name: 'Kennedy Krieger Institute — Center for Autism', detail: 'Baltimore, MD. Nationally recognized autism diagnostic and treatment center. Comprehensive evaluations.', type: 'both', tags: ['All ages', 'Nationally ranked', 'ADOS-2', 'ADI-R', 'Telehealth available', 'School-accepted'], phone: '443-923-9400', url: 'https://www.kennedykrieger.org' },
  { id: 'md_jhopkins', state: 'MD', name: 'Johns Hopkins — Developmental Medicine', detail: 'Baltimore, MD. World-class evaluation center affiliated with Johns Hopkins Medicine.', type: 'inperson', tags: ['All ages', 'World-class', 'ADOS-2', 'School-accepted'], phone: '410-955-5000', url: 'https://www.hopkinsmedicine.org' },

  /* ── Massachusetts ── */
  { id: 'ma_lurie', state: 'MA', name: 'Lurie Center for Autism — Mass General', detail: 'Lexington, MA. One of the nation\'s leading autism evaluation and research centers.', type: 'inperson', tags: ['All ages', 'Nationally ranked', 'ADOS-2', 'ADI-R', 'School-accepted'], phone: '781-860-1700', url: 'https://www.massgeneral.org/lurie-center' },
  { id: 'ma_boston_childrens', state: 'MA', name: 'Boston Children\'s Hospital — Autism Program', detail: 'Boston, MA. World-renowned children\'s hospital with comprehensive autism evaluations.', type: 'inperson', tags: ['All ages', 'World-class', 'ADOS-2', 'School-accepted'], phone: '617-355-6000', url: 'https://www.childrenshospital.org' },

  /* ── Michigan ── */
  { id: 'mi_umich', state: 'MI', name: 'University of Michigan — Autism & Communication Disorders Center', detail: 'Ann Arbor, MI. University-based comprehensive autism evaluations.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '734-936-8000', url: 'https://www.med.umich.edu' },
  { id: 'mi_spectrum', state: 'MI', name: 'Spectrum Health — Developmental Pediatrics', detail: 'Grand Rapids, MI. West Michigan\'s leading developmental evaluation center.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'ADOS-2', 'School-accepted'], phone: '616-391-9000', url: 'https://www.spectrumhealth.org' },

  /* ── Minnesota ── */
  { id: 'mn_mayo', state: 'MN', name: 'Mayo Clinic — Developmental & Behavioral Pediatrics', detail: 'Rochester, MN. World-class evaluation at Mayo Clinic. Comprehensive multidisciplinary assessments.', type: 'inperson', tags: ['All ages', 'World-class', 'ADOS-2', 'ADI-R', 'School-accepted'], phone: '507-284-2511', url: 'https://www.mayoclinic.org' },
  { id: 'mn_childrens', state: 'MN', name: 'Children\'s Minnesota — Developmental Pediatrics', detail: 'Minneapolis, MN. Comprehensive autism evaluations at Minnesota\'s leading children\'s hospital.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'ADOS-2', 'School-accepted'], phone: '612-813-6000', url: 'https://www.childrensmn.org' },

  /* ── Mississippi ── */
  { id: 'ms_ummc', state: 'MS', name: 'UMMC Children\'s of Mississippi — Developmental Pediatrics', detail: 'Jackson, MS. Mississippi\'s primary children\'s hospital with autism diagnostic services.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'ADOS-2', 'School-accepted'], phone: '601-984-1000', url: 'https://www.umc.edu/som/Departments%20and%20Offices/SOM%20Departments/Pediatrics/Divisions/Developmental-Behavioral-Pediatrics' },

  /* ── Missouri ── */
  { id: 'mo_stlouis', state: 'MO', name: 'St. Louis Children\'s Hospital — Developmental Pediatrics', detail: 'St. Louis, MO. Washington University-affiliated children\'s hospital with comprehensive autism evaluations.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '314-454-6000', url: 'https://www.stlouischildrens.org' },
  { id: 'mo_childrens_mercy', state: 'MO', name: 'Children\'s Mercy — Developmental & Behavioral Health', detail: 'Kansas City, MO. Comprehensive autism evaluations at the region\'s leading children\'s hospital.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'ADOS-2', 'School-accepted'], phone: '816-234-3000', url: 'https://www.childrensmercy.org' },

  /* ── Montana ── */
  { id: 'mt_shodair', state: 'MT', name: 'Shodair Children\'s Hospital — Developmental Services', detail: 'Helena, MT. Montana\'s primary children\'s hospital with developmental evaluation services.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'School-accepted'], phone: '406-444-7500', url: 'https://www.shodair.org' },

  /* ── Nebraska ── */
  { id: 'ne_munroe_meyer', state: 'NE', name: 'Munroe-Meyer Institute — University of Nebraska', detail: 'Omaha, NE. University-based center specializing in developmental disabilities and autism evaluations.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '402-559-6430', url: 'https://www.unmc.edu/mmi' },

  /* ── Nevada ── */
  { id: 'nv_renown', state: 'NV', name: 'Renown Children\'s Hospital — Developmental Pediatrics', detail: 'Reno, NV. Northern Nevada\'s primary developmental evaluation center.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'ADOS-2', 'School-accepted'], phone: '775-982-4000', url: 'https://www.renown.org' },

  /* ── New Hampshire ── */
  { id: 'nh_dartmouth', state: 'NH', name: 'Dartmouth-Hitchcock — Developmental Pediatrics', detail: 'Lebanon, NH. University-based comprehensive autism evaluations for NH families.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '603-650-5000', url: 'https://www.dartmouth-hitchcock.org' },

  /* ── New Jersey ── */
  { id: 'nj_rutgers', state: 'NJ', name: 'Rutgers Center for Autism Research, Education & Services (CAARES)', detail: 'Piscataway, NJ. University-based autism evaluation and research center.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '732-235-9300', url: 'https://rwjms.rutgers.edu/caares' },
  { id: 'nj_chop_nj', state: 'NJ', name: 'CHOP — New Jersey Locations', detail: 'Multiple NJ locations. Children\'s Hospital of Philadelphia network serving South Jersey families.', type: 'inperson', tags: ['All ages', 'Nationally ranked', 'ADOS-2', 'School-accepted'], phone: '215-590-1000', url: 'https://www.chop.edu' },

  /* ── New Mexico ── */
  { id: 'nm_unm', state: 'NM', name: 'UNM Health — Developmental Pediatrics', detail: 'Albuquerque, NM. University of New Mexico\'s primary developmental evaluation program.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '505-272-2200', url: 'https://hsc.unm.edu' },

  /* ── New York ── */
  { id: 'ny_columbia', state: 'NY', name: 'Columbia University — Center for Autism and the Developing Brain', detail: 'White Plains, NY. World-class autism evaluation center affiliated with Columbia and Weill Cornell.', type: 'inperson', tags: ['All ages', 'World-class', 'ADOS-2', 'ADI-R', 'School-accepted'], phone: '914-997-5959', url: 'https://www.nyp.org/cadb' },
  { id: 'ny_nyu', state: 'NY', name: 'NYU Langone — Child Study Center', detail: 'New York, NY. Comprehensive autism evaluations at one of the nation\'s top academic medical centers.', type: 'inperson', tags: ['All ages', 'Nationally ranked', 'ADOS-2', 'School-accepted'], phone: '212-263-6622', url: 'https://www.nyulangone.org/locations/child-study-center' },

  /* ── North Carolina ── */
  { id: 'nc_unc', state: 'NC', name: 'UNC TEACCH Autism Program', detail: 'Chapel Hill, NC. World-renowned autism program. Comprehensive evaluations using TEACCH methodology.', type: 'inperson', tags: ['All ages', 'World-class', 'TEACCH', 'ADOS-2', 'School-accepted'], phone: '919-966-2174', url: 'https://teacch.com' },
  { id: 'nc_duke', state: 'NC', name: 'Duke Center for Autism and Brain Development', detail: 'Durham, NC. Duke University comprehensive autism evaluation and research center.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '919-681-0014', url: 'https://autismcenter.duke.edu' },

  /* ── North Dakota ── */
  { id: 'nd_sanford', state: 'ND', name: 'Sanford Children\'s — Developmental Pediatrics', detail: 'Fargo, ND. North Dakota\'s primary developmental evaluation center.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'ADOS-2', 'School-accepted'], phone: '701-234-2000', url: 'https://www.sanfordhealth.org' },

  /* ── Ohio ── */
  { id: 'oh_nationwide', state: 'OH', name: 'Nationwide Children\'s Hospital — Autism Center', detail: 'Columbus, OH. One of the nation\'s top children\'s hospitals with comprehensive autism evaluations.', type: 'inperson', tags: ['All ages', 'Nationally ranked', 'ADOS-2', 'ADI-R', 'School-accepted'], phone: '614-722-2000', url: 'https://www.nationwidechildrens.org' },
  { id: 'oh_cleveland', state: 'OH', name: 'Cleveland Clinic — Center for Autism', detail: 'Cleveland, OH. World-class evaluation center at Cleveland Clinic.', type: 'inperson', tags: ['All ages', 'World-class', 'ADOS-2', 'School-accepted'], phone: '216-444-2200', url: 'https://my.clevelandclinic.org' },

  /* ── Oklahoma ── */
  { id: 'ok_ou', state: 'OK', name: 'OU Children\'s — Developmental Pediatrics', detail: 'Oklahoma City, OK. University of Oklahoma\'s primary developmental evaluation program.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '405-271-5000', url: 'https://www.ouhealth.com' },

  /* ── Oregon ── */
  { id: 'or_ohsu', state: 'OR', name: 'OHSU — Child Development & Rehabilitation Center', detail: 'Portland, OR. Oregon Health & Science University comprehensive autism evaluations.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '503-494-8311', url: 'https://www.ohsu.edu/cdrc' },

  /* ── Pennsylvania ── */
  { id: 'pa_chop', state: 'PA', name: 'Children\'s Hospital of Philadelphia — Autism Center', detail: 'Philadelphia, PA. One of the nation\'s top children\'s hospitals. Comprehensive autism evaluations.', type: 'inperson', tags: ['All ages', 'Nationally ranked', 'ADOS-2', 'ADI-R', 'School-accepted'], phone: '215-590-1000', url: 'https://www.chop.edu/centers-programs/autism-center' },
  { id: 'pa_pitt', state: 'PA', name: 'UPMC Children\'s Hospital — Autism Center', detail: 'Pittsburgh, PA. University of Pittsburgh Medical Center comprehensive autism evaluations.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '412-692-5325', url: 'https://www.chp.edu' },

  /* ── Rhode Island ── */
  { id: 'ri_hasbro', state: 'RI', name: 'Hasbro Children\'s Hospital — Developmental Pediatrics', detail: 'Providence, RI. Rhode Island\'s primary children\'s hospital with autism diagnostic services.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'ADOS-2', 'School-accepted'], phone: '401-444-4000', url: 'https://www.lifespan.org/hasbro-childrens-hospital' },

  /* ── South Carolina ── */
  { id: 'sc_musc', state: 'SC', name: 'MUSC Children\'s Health — Developmental Pediatrics', detail: 'Charleston, SC. Medical University of South Carolina comprehensive autism evaluations.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '843-792-1414', url: 'https://musckids.org' },

  /* ── South Dakota ── */
  { id: 'sd_sanford', state: 'SD', name: 'Sanford Children\'s — Developmental Pediatrics (Sioux Falls)', detail: 'Sioux Falls, SD. South Dakota\'s primary developmental evaluation center.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'ADOS-2', 'School-accepted'], phone: '605-333-1000', url: 'https://www.sanfordhealth.org' },

  /* ── Tennessee ── */
  { id: 'tn_vanderbilt', state: 'TN', name: 'Vanderbilt Kennedy Center — Treatment and Research Institute for Autism', detail: 'Nashville, TN. World-renowned autism evaluation and research center.', type: 'inperson', tags: ['All ages', 'World-class', 'ADOS-2', 'ADI-R', 'School-accepted'], phone: '615-322-8240', url: 'https://vkc.vumc.org/vkc/triad' },
  { id: 'tn_lebonheur', state: 'TN', name: 'Le Bonheur Children\'s Hospital — Developmental Pediatrics', detail: 'Memphis, TN. Comprehensive autism evaluations at West Tennessee\'s leading children\'s hospital.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'ADOS-2', 'School-accepted'], phone: '901-287-5437', url: 'https://www.lebonheur.org' },

  /* ── Texas ── */
  { id: 'tx_bcm', state: 'TX', name: 'Baylor College of Medicine — Meyer Center for Developmental Pediatrics', detail: 'Houston, TX. One of the nation\'s top autism diagnostic centers, affiliated with Texas Children\'s Hospital.', type: 'inperson', tags: ['All ages', 'Nationally ranked', 'ADOS-2', 'School-accepted'], phone: '832-822-3690', url: 'https://www.bcm.edu/healthcare/care-centers/meyer-center' },

  /* ── Utah ── */
  { id: 'ut_primary', state: 'UT', name: 'Primary Children\'s Hospital — Developmental Pediatrics', detail: 'Salt Lake City, UT. Utah\'s flagship children\'s hospital with comprehensive autism evaluations.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'ADOS-2', 'School-accepted'], phone: '801-662-1000', url: 'https://intermountainhealthcare.org/primary-childrens' },

  /* ── Vermont ── */
  { id: 'vt_uvmmc', state: 'VT', name: 'UVM Medical Center — Developmental Pediatrics', detail: 'Burlington, VT. University of Vermont\'s primary developmental evaluation program.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '802-847-0000', url: 'https://www.uvmhealth.org' },

  /* ── Virginia ── */
  { id: 'va_chkd', state: 'VA', name: 'CHKD Developmental Behavioral Pediatrics', detail: 'Norfolk, VA. Children\'s Hospital of the King\'s Daughters — one of VA\'s most established autism evaluation centers.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'ADOS-2', 'School-accepted'], phone: '757-668-7243', url: 'https://www.chkd.org/services/autism-diagnostic-center/' },
  { id: 'va_uva', state: 'VA', name: 'UVA Neurodevelopmental & Behavioral Pediatrics', detail: 'Charlottesville, VA. University of Virginia program with comprehensive developmental and autism evaluations.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'School-accepted'], phone: '434-924-8832', url: null },
  { id: 'va_telehealth_kp', state: 'VA', name: 'Kennedy Krieger Institute — Telehealth Diagnostic', detail: 'Maryland-based, licensed in VA. Nationally recognized autism diagnostic program with telehealth options for Virginia families.', type: 'telehealth', tags: ['VA-licensed telehealth', 'Nationally recognized', 'ADOS-2', 'Ages 2+'], phone: '443-923-9400', url: 'https://www.kennedykrieger.org/patient-care/centers-and-programs/center-for-autism-and-related-disorders' },

  /* ── Washington ── */
  { id: 'wa_seattle_childrens', state: 'WA', name: 'Seattle Children\'s — Autism Center', detail: 'Seattle, WA. One of the nation\'s top children\'s hospitals with comprehensive autism evaluations.', type: 'inperson', tags: ['All ages', 'Nationally ranked', 'ADOS-2', 'School-accepted'], phone: '206-987-2000', url: 'https://www.seattlechildrens.org/clinics/autism-center' },
  { id: 'wa_uw', state: 'WA', name: 'UW Autism Center', detail: 'Seattle, WA. University of Washington research and clinical evaluation center.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'ADI-R', 'School-accepted'], phone: '206-221-6806', url: 'https://depts.washington.edu/uwautism' },

  /* ── West Virginia ── */
  { id: 'wv_wvu', state: 'WV', name: 'WVU Medicine Children\'s — Developmental Pediatrics', detail: 'Morgantown, WV. West Virginia University\'s primary developmental evaluation program.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '304-598-4000', url: 'https://wvumedicine.org/childrens' },

  /* ── Wisconsin ── */
  { id: 'wi_chw', state: 'WI', name: 'Children\'s Wisconsin — Developmental Pediatrics', detail: 'Milwaukee, WI. Wisconsin\'s leading children\'s hospital with comprehensive autism evaluations.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'ADOS-2', 'School-accepted'], phone: '414-266-2000', url: 'https://childrenswi.org' },
  { id: 'wi_uw', state: 'WI', name: 'UW Health — Waisman Center', detail: 'Madison, WI. University of Wisconsin research and clinical evaluation center for developmental disabilities.', type: 'inperson', tags: ['All ages', 'University-affiliated', 'ADOS-2', 'School-accepted'], phone: '608-263-5776', url: 'https://www.waisman.wisc.edu' },

  /* ── Wyoming ── */
  { id: 'wy_uchealth', state: 'WY', name: 'UCHealth — Developmental Pediatrics (Cheyenne)', detail: 'Cheyenne, WY. Primary developmental evaluation center for Wyoming families.', type: 'inperson', tags: ['All ages', 'Hospital-based', 'School-accepted'], phone: '307-778-1000', url: 'https://www.uchealth.org' },

  /* ── Nationwide (shown when state is unknown or as supplement) ── */
  { id: 'national_kennedy_krieger', state: 'NATIONAL', name: 'Kennedy Krieger Institute — Telehealth (Nationwide)', detail: 'Baltimore, MD. Nationally recognized autism diagnostic program. Telehealth available in most states.', type: 'telehealth', tags: ['Nationwide telehealth', 'Nationally recognized', 'ADOS-2', 'Ages 2+'], phone: '443-923-9400', url: 'https://www.kennedykrieger.org' },
  { id: 'national_autism_speaks', state: 'NATIONAL', name: 'Autism Speaks Provider Network', detail: 'Nationwide. Curated network of telehealth and in-person providers specializing in autism evaluations.', type: 'both', tags: ['Nationwide', 'Telehealth + In-person', 'ADOS-2', 'Ages 18mo+'], phone: '888-288-4762', url: 'https://www.autismspeaks.org/resource-guide' },
  { id: 'national_as_you_are', state: 'NATIONAL', name: 'As You Are', detail: 'Virtual autism evaluations for kids 16 months to 10 years, by board-certified physicians. Available in 48 states plus DC. Accepts Medicaid and TRICARE (coverage varies by state). No waitlist. Confirm your state when you book.', type: 'telehealth', tags: ['Telehealth', 'Kids 16mo-10yr', 'Medicaid + TRICARE', 'No waitlist'], phone: '866-219-8595', url: 'https://asyouare.com', last_verified: '2026-09' },
  { id: 'national_prosper_health', state: 'NATIONAL', name: 'Prosper Health', detail: 'Telehealth autism diagnosis built specifically for adults. Covered by insurance, most families pay under $80. No waitlists.', type: 'telehealth', tags: ['Telehealth', 'Adults', 'Insurance-covered', 'No waitlist'], phone: '954-366-9978', url: 'https://www.prosperhealth.io', last_verified: '2026-09', coverage: ['CA','CO','CT','FL','GA','ID','IL','MD','MA','MI','NE','NV','NJ','NY','NC','OH','OR','PA','SC','TN','TX','UT','VA','WI'] },
  { id: 'national_inbloom', state: 'NATIONAL', name: 'InBloom Autism Services', detail: 'Autism diagnostic evaluations for young children (18 months to about 4 years), in-person and via telehealth (Tele-ASD-Peds). Led by a licensed clinical psychologist, and you stay with your child throughout.', type: 'both', tags: ['Telehealth + In-person', 'Young children', 'Psychologist-led'], phone: '888-754-0398', url: 'https://inbloomautism.com', last_verified: '2026-09', coverage: ['AZ','CO','CT','FL','TX','WI'] },
  { id: 'national_avela', state: 'NATIONAL', name: 'Avela Health', detail: 'Online autism and ADHD evaluations for children, teens, and adults, by doctoral-level psychologists. In-network with Blue Cross Blue Shield in the states it serves.', type: 'telehealth', tags: ['Telehealth', 'Kids, teens & adults', 'Psychologist-led'], phone: '855-328-5931', url: 'https://www.avelahealth.com', last_verified: '2026-09', coverage: ['NJ','PA','SC'] },
];

/**
 * Returns evaluators for a given state: the in-state centers first, then the
 * national telehealth providers that actually serve that state. National
 * providers with a `coverage` list only appear for states they cover; those
 * without one are available everywhere. When no state is known, we show all
 * national providers so families still have somewhere real to start.
 */
export function getEvaluatorsForState(state: string): Evaluator[] {
  const stateUpper = (state || '').toUpperCase().trim();
  const national = EVALUATORS.filter(e => e.state === 'NATIONAL');

  // No state (or explicit NATIONAL request): national providers only.
  if (!stateUpper || stateUpper === 'NATIONAL') return national;

  const stateMatches = EVALUATORS.filter(e => e.state === stateUpper);
  const nationalForState = national.filter(e => !e.coverage || e.coverage.includes(stateUpper));
  return [...stateMatches, ...nationalForState];
}

/** Maps full state names to 2-letter codes */
export const STATE_ABBR: Record<string, string> = {
  'alabama': 'AL', 'alaska': 'AK', 'arizona': 'AZ', 'arkansas': 'AR',
  'california': 'CA', 'colorado': 'CO', 'connecticut': 'CT', 'delaware': 'DE',
  'florida': 'FL', 'georgia': 'GA', 'hawaii': 'HI', 'idaho': 'ID',
  'illinois': 'IL', 'indiana': 'IN', 'iowa': 'IA', 'kansas': 'KS',
  'kentucky': 'KY', 'louisiana': 'LA', 'maine': 'ME', 'maryland': 'MD',
  'massachusetts': 'MA', 'michigan': 'MI', 'minnesota': 'MN', 'mississippi': 'MS',
  'missouri': 'MO', 'montana': 'MT', 'nebraska': 'NE', 'nevada': 'NV',
  'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY',
  'north carolina': 'NC', 'north dakota': 'ND', 'ohio': 'OH', 'oklahoma': 'OK',
  'oregon': 'OR', 'pennsylvania': 'PA', 'rhode island': 'RI', 'south carolina': 'SC',
  'south dakota': 'SD', 'tennessee': 'TN', 'texas': 'TX', 'utah': 'UT',
  'vermont': 'VT', 'virginia': 'VA', 'washington': 'WA', 'west virginia': 'WV',
  'wisconsin': 'WI', 'wyoming': 'WY',
};

export function normalizeState(input: string): string {
  if (!input) return '';
  const lower = input.toLowerCase().trim();
  // If it's already a 2-letter code
  if (input.length === 2) return input.toUpperCase();
  return STATE_ABBR[lower] || input.toUpperCase();
}
