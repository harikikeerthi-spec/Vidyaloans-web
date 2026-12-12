import { Injectable } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { EmailService } from '../auth/email.service';
import { PrismaService } from '../prisma/prisma.service';
import { randomUUID } from 'crypto';

@Injectable()
export class ReferenceService {
  private get db() {
    return this.supabase.getClient();
  }

  constructor(
    private supabase: SupabaseService,
    private emailService: EmailService,
    private prisma: PrismaService,
  ) { }

  // ==================== LOAN TYPES ====================

  async getAllLoanTypes() {
    const { data } = await this.db
      .from('LoanType')
      .select('*')
      .order('isPopular', { ascending: false })
      .order('name', { ascending: true });
    return { success: true, data: data || [] };
  }

  async getPopularLoanTypes() {
    const { data } = await this.db
      .from('LoanType')
      .select('*')
      .eq('isPopular', true)
      .order('name', { ascending: true });
    return { success: true, data: data || [] };
  }

  async getLoanTypeById(id: string) {
    const { data } = await this.db.from('LoanType').select('*').eq('id', id).single();
    return { success: true, data };
  }

  // ==================== UNIVERSITIES ====================

  async getAllUniversities(filters: any) {
    const { country, ranking, limit = 20, offset = 0 } = filters;

    let query = this.db
      .from('University')
      .select('*', { count: 'exact' })
      .order('isFeatured', { ascending: false })
      .order('ranking', { ascending: true })
      .range(offset, offset + limit - 1);

    if (country) query = query.ilike('country', `%${country}%`);
    if (ranking) query = query.lte('ranking', parseInt(ranking));

    const { data, count } = await query;
    return {
      success: true,
      data: data || [],
      pagination: { total: count || 0, limit, offset, hasMore: offset + (data?.length || 0) < (count || 0) },
    };
  }

  async getFeaturedUniversities(limit: number) {
    const { data } = await this.db
      .from('University')
      .select('*')
      .eq('isFeatured', true)
      .order('ranking', { ascending: true })
      .limit(limit);
    return { success: true, data: data || [] };
  }

  async getUniversityById(id: string) {
    const { data } = await this.db.from('University').select('*').eq('id', id).single();
    return { success: true, data };
  }

  async getUniversitiesByCountry(country: string) {
    const { data } = await this.db
      .from('University')
      .select('*')
      .ilike('country', country)
      .order('ranking', { ascending: true });
    return { success: true, data: data || [] };
  }

  // ==================== BANKS ====================

  private static readonly FIXED_PARTNER_SLUGS = ['auxilo', 'poonawalla', 'avanse', 'credila', 'idfc'];

  public static readonly DEFAULT_CORE_BANKS = [
    {
      id: "0a8f4c3b-ff0b-479b-8815-d46a43e95309",
      name: "Auxilo Finserve",
      shortName: "auxilo",
      country: "India",
      type: "NBFC",
      loanTypes: ["Education Loan"],
      educationLoan: true,
      interestRateMin: 10.25,
      interestRateMax: 14.0,
      maxLoanAmount: "₹1.5 Crore",
      collateralRequired: false,
      collateralFreeLimit: "50 Lakhs",
      processingFee: "1% + GST",
      processingTime: "48 hours",
      features: [
        "100% Financing: Covers tuition, living expenses, and travel",
        "Fast Digital Approval: Sanction within 48 to 72 hours",
        "No Collateral: Up to ₹50 Lakhs for premier universities"
      ],
      website: "https://www.auxilo.com",
      contactNumber: "1800 266 4333",
      email: "support@auxilo.com",
      logoUrl: "/banks/auxilo.png",
      isPopular: true
    },
    {
      id: "8506bc1d-1c31-415b-9d3e-8b73c77957dd",
      name: "Poonawalla Fincorp",
      shortName: "poonawalla",
      country: "India",
      type: "NBFC",
      loanTypes: ["Education Loan"],
      educationLoan: true,
      interestRateMin: 10.25,
      interestRateMax: 13.9,
      maxLoanAmount: "₹75 Lakhs",
      collateralRequired: false,
      collateralFreeLimit: "40 Lakhs",
      processingFee: "1% + GST",
      processingTime: "48 hours",
      features: [
        "Minimal Documentation & quick turnaround",
        "Competitive ROI for STEM and Management programs",
        "Transparent fee structure with no hidden costs"
      ],
      website: "https://poonawallafincorp.com",
      contactNumber: "1800 208 0000",
      email: "customercare@poonawallafincorp.com",
      logoUrl: "/banks/poonawalla.jpg",
      isPopular: true
    },
    {
      id: "e2bcaeb5-dcac-44d6-8d08-1c765734e3e6",
      name: "Avanse Financial",
      shortName: "avanse",
      country: "India",
      type: "NBFC",
      loanTypes: ["Education Loan"],
      educationLoan: true,
      interestRateMin: 10.25,
      interestRateMax: 14.25,
      maxLoanAmount: "No Limit",
      collateralRequired: false,
      collateralFreeLimit: "50 Lakhs",
      processingFee: "1% + GST",
      processingTime: "48 hours",
      features: [
        "High Loan Amounts with flexible collateral terms",
        "Living Expenses & Living Pre-requisite Funding",
        "Comprehensive coverage of global universities"
      ],
      website: "https://www.avanse.com",
      contactNumber: "1800 222 344",
      email: "response@avanse.com",
      logoUrl: "/banks/avanse.png",
      isPopular: true
    },
    {
      id: "dc0f1ccd-d356-411f-a84f-6ee0cde853af",
      name: "HDFC Credila",
      shortName: "credila",
      country: "India",
      type: "NBFC",
      loanTypes: ["Education Loan"],
      educationLoan: true,
      interestRateMin: 10.25,
      interestRateMax: 13.75,
      maxLoanAmount: "No Limit",
      collateralRequired: false,
      collateralFreeLimit: "50 Lakhs",
      processingFee: "1% + GST",
      processingTime: "48 hours",
      features: [
        "Specialist Education Lender: Customized loans for 35+ countries",
        "Pre-Visa Disbursal: Proof of funds before visa interview",
        "Flexible Co-borrower: Non-standard co-applicant flexibility"
      ],
      website: "https://www.hdfccredila.com",
      contactNumber: "1800 209 8840",
      email: "loan@hdfccredila.com",
      logoUrl: "/banks/credila.png",
      isPopular: true
    },
    {
      id: "f7ec4238-2e44-48d9-a5f9-ba94bf344837",
      name: "IDFC FIRST Bank",
      shortName: "idfc",
      country: "India",
      type: "Private",
      loanTypes: ["Education Loan"],
      educationLoan: true,
      interestRateMin: 10.25,
      interestRateMax: 13.5,
      maxLoanAmount: "₹1.5 Crore",
      collateralRequired: false,
      collateralFreeLimit: "50 Lakhs",
      processingFee: "1% + GST",
      processingTime: "48 hours",
      features: [
        "100% Financing: Covers tuition, living expenses, and travel",
        "Fast Digital Approval: Sanction within 48 to 72 hours",
        "No Collateral: Up to ₹50 Lakhs for premier universities"
      ],
      website: "https://www.idfcfirstbank.com",
      contactNumber: "1800 10 888",
      email: "educationloan@idfcfirstbank.com",
      logoUrl: "/banks/idfc.png",
      isPopular: true
    }
  ];

  private sortBanksByFixedOrder(banks: any[]): any[] {
    const order = ReferenceService.FIXED_PARTNER_SLUGS;
    return [...banks].sort((a, b) => {
      const slugA = (a.shortName || '').toLowerCase().trim();
      const slugB = (b.shortName || '').toLowerCase().trim();
      const idxA = order.indexOf(slugA);
      const idxB = order.indexOf(slugB);

      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return (a.name || '').localeCompare(b.name || '');
    });
  }

  async getAllBanks() {
    const { data } = await this.db
      .from('Bank')
      .select('*')
      .order('isPopular', { ascending: false })
      .order('name', { ascending: true });

    const dbList = data || [];
    const merged = dbList.length > 0 ? [...dbList] : [...ReferenceService.DEFAULT_CORE_BANKS];

    return { success: true, data: this.sortBanksByFixedOrder(merged) };
  }

  async getPopularBanks() {
    const { data } = await this.db
      .from('Bank')
      .select('*')
      .eq('isPopular', true)
      .order('name', { ascending: true });
    return { success: true, data: this.sortBanksByFixedOrder(data || []) };
  }

  async getBankById(id: string) {
    const { data } = await this.db.from('Bank').select('*').eq('id', id).maybeSingle();
    if (!data) {
      const fallback = ReferenceService.DEFAULT_CORE_BANKS.find(b => b.id === id);
      if (fallback) return { success: true, data: fallback };
    }
    return { success: true, data };
  }

  async getBankBySlug(slug: string) {
    const cleanSlug = (slug || '').toLowerCase().trim();
    const { data } = await this.db.from('Bank').select('*').eq('shortName', cleanSlug).maybeSingle();
    if (!data) {
      const fallback = ReferenceService.DEFAULT_CORE_BANKS.find(
        b => b.shortName.toLowerCase() === cleanSlug || b.name.toLowerCase().includes(cleanSlug)
      );
      if (fallback) return { success: true, data: fallback };
    }
    return { success: true, data };
  }

  private sanitizeBankPayload(bankData: any): Record<string, any> {
    const allowedFields = [
      'name',
      'shortName',
      'country',
      'type',
      'loanTypes',
      'educationLoan',
      'interestRateMin',
      'interestRateMax',
      'maxLoanAmount',
      'collateralRequired',
      'collateralFreeLimit',
      'processingFee',
      'processingTime',
      'features',
      'website',
      'contactNumber',
      'email',
      'logoUrl',
      'isPopular',
    ];
    const sanitized: Record<string, any> = {};
    for (const key of allowedFields) {
      if (bankData && bankData[key] !== undefined) {
        sanitized[key] = bankData[key];
      }
    }
    return sanitized;
  }

  async createBank(bankData: any) {
    const now = new Date().toISOString();
    const payload = {
      id: bankData.id || randomUUID(),
      createdAt: now,
      updatedAt: now,
      ...this.sanitizeBankPayload(bankData),
    };
    const { data, error } = await this.db.from('Bank').insert([payload]).select().single();
    if (error) throw new Error(error.message);

    // If an email address is provided for the bank partner entity, dispatch onboarding verification email
    if (bankData.email) {
      try {
        await this.emailService.sendBankPartnerOnboardingEmail(
          bankData.email,
          bankData.name,
          bankData.type || 'Lending Partner',
          bankData.contactNumber,
        );
      } catch (emailErr: any) {
        console.warn('[ReferenceService] Failed to send bank partner onboarding email:', emailErr?.message || emailErr);
      }
    }

    return { success: true, data };
  }

  async updateBank(id: string, bankData: any) {
    const now = new Date().toISOString();
    const payload = {
      ...this.sanitizeBankPayload(bankData),
      updatedAt: now,
    };

    // Check if the bank exists in the database
    const { data: existing } = await this.db.from('Bank').select('id, name, shortName').eq('id', id).maybeSingle();

    if (!existing) {
      // If it doesn't exist, it is a default core partner that was serving from memory fallback.
      // Look up default fallback values so all required DB fields are satisfied
      const fallback = ReferenceService.DEFAULT_CORE_BANKS.find(
        b => b.id === id || (b.shortName && b.shortName.toLowerCase() === (bankData.shortName || '').toLowerCase())
      );

      const insertPayload = {
        ...this.sanitizeBankPayload(fallback || {}),
        ...payload,
        id,
        createdAt: now,
        updatedAt: now,
      };

      const { data: inserted, error: insertError } = await this.db
        .from('Bank')
        .insert([insertPayload])
        .select()
        .maybeSingle();

      if (insertError) throw new Error(insertError.message);
      return { success: true, data: inserted };
    }

    const { data, error } = await this.db.from('Bank').update(payload).eq('id', id).select().maybeSingle();
    if (error) throw new Error(error.message);
    return { success: true, data };
  }

  async deleteBank(id: string) {
    const { error } = await this.db.from('Bank').delete().eq('id', id);
    if (error) throw new Error(error.message);
    return { success: true, message: 'Bank deleted successfully' };
  }

  async getBanksByType(type: string) {
    const { data } = await this.db
      .from('Bank')
      .select('*')
      .eq('type', type)
      .order('name', { ascending: true });
    return { success: true, data: data || [] };
  }

  async getDisbursedAmount() {
    // 1. Sum all confirmed disbursement amounts from the Disbursement table
    // (inserted by bank-dashboard.service.ts confirmDisbursement)
    const { data: disbursements } = await this.db
      .from('Disbursement')
      .select('amount')
      .eq('status', 'CONFIRMED');
    const totalDisbTable = (disbursements || []).reduce((sum, d) => sum + (Number(d.amount) || 0), 0);

    // 2. Cross-check: sum amount from LoanApplication where status = 'disbursed'
    const { data: apps } = await this.db
      .from('LoanApplication')
      .select('amount')
      .eq('status', 'disbursed');
    const totalAppsAmountDisbursed = (apps || []).reduce((sum, a) => sum + (Number(a.amount) || 0), 0);

    // Take the maximum to avoid double counting between the two sources
    const actualDisbursed = Math.max(totalDisbTable, totalAppsAmountDisbursed);

    // 1 Crore = 10,000,000 Rupees. Minimum display baseline = 100 Crores.
    const baseCr = 100;
    const actualCr = actualDisbursed / 10_000_000;
    const totalCr = baseCr + actualCr;

    // Show "₹100Cr+" as floor until real disbursements push above 100Cr.
    // Once total exceeds 100Cr, show the precise live figure.
    let formatted: string;
    if (actualCr <= 0) {
      formatted = `₹100Cr+`;
    } else if (totalCr % 1 === 0) {
      formatted = `₹${totalCr.toFixed(0)}Cr+`;
    } else {
      formatted = `₹${totalCr.toFixed(1)}Cr+`;
    }

    return {
      success: true,
      data: {
        totalDisbursed: totalCr,
        actualDisbursedRs: actualDisbursed,
        formatted
      }
    };
  }

  async getPlatformStats() {
    const baseStudents = 1000;
    const baseCountries = 30;
    const basePrograms = 18000;

    let dynamicUserCount = 0;
    try {
      const { count, error } = await this.db
        .from('User')
        .select('*', { count: 'exact', head: true });
      if (!error && typeof count === 'number') {
        dynamicUserCount = count;
      }
    } catch (e) {
      console.error('Error fetching user count for platform stats:', e);
    }

    let countryCount = baseCountries;
    try {
      const { count, error } = await this.db
        .from('Country')
        .select('*', { count: 'exact', head: true });
      if (!error && typeof count === 'number' && count > baseCountries) {
        countryCount = count;
      }
    } catch (e) { }

    let programCount = basePrograms;
    try {
      const { count, error } = await this.db
        .from('Program')
        .select('*', { count: 'exact', head: true });
      if (!error && typeof count === 'number' && count > basePrograms) {
        programCount = count;
      }
    } catch (e) { }

    const totalStudents = baseStudents + dynamicUserCount;
    const roundedStudents = Math.floor(totalStudents / 1000) * 1000;
    const studentsFormatted = totalStudents >= 100000
      ? `${(totalStudents / 100000).toFixed(1)} lakh`
      : `${roundedStudents.toLocaleString()}+`;

    return {
      success: true,
      data: {
        students: totalStudents,
        studentsFormatted,
        rawStudents: totalStudents,
        countries: countryCount,
        countriesFormatted: `${countryCount}+`,
        programs: programCount,
        programsFormatted: `${programCount.toLocaleString()}+`,
        lenders: 5,
        lendersFormatted: '5+',
        approvalHours: '48h',
      },
    };
  }



  // ==================== COUNTRIES ====================

  private countriesStore = [
    { id: 'cnt-1', name: 'USA', code: 'US', flag: '🇺🇸', region: 'North America', popularForStudy: true, isActive: true },
    { id: 'cnt-2', name: 'UK', code: 'GB', flag: '🇬🇧', region: 'Europe', popularForStudy: true, isActive: true },
    { id: 'cnt-3', name: 'Canada', code: 'CA', flag: '🇨🇦', region: 'North America', popularForStudy: true, isActive: true },
    { id: 'cnt-4', name: 'Australia', code: 'AU', flag: '🇦🇺', region: 'Oceania', popularForStudy: true, isActive: true },
    { id: 'cnt-5', name: 'Germany', code: 'DE', flag: '🇩🇪', region: 'Europe', popularForStudy: true, isActive: true },
    { id: 'cnt-6', name: 'Ireland', code: 'IE', flag: '🇮🇪', region: 'Europe', popularForStudy: true, isActive: true },
    { id: 'cnt-7', name: 'New Zealand', code: 'NZ', flag: '🇳🇿', region: 'Oceania', popularForStudy: true, isActive: true },
  ];

  async getAllCountries() {
    try {
      const { data } = await this.db
        .from('Country')
        .select('*')
        .order('popularForStudy', { ascending: false })
        .order('name', { ascending: true });

      if (data && data.length > 0) {
        // Deduplicate DB items by name
        const seenNames = new Set<string>();
        const uniqueData: any[] = [];
        for (const c of data) {
          const key = (c.name || '').toLowerCase().trim();
          if (key && !seenNames.has(key)) {
            seenNames.add(key);
            uniqueData.push(c);
          }
        }
        const existingIds = new Set(uniqueData.map((c: any) => c.id));
        const extraFromStore = this.countriesStore.filter(
          c => !existingIds.has(c.id) && !seenNames.has((c.name || '').toLowerCase().trim())
        );
        return { success: true, data: [...uniqueData, ...extraFromStore] };
      }
    } catch (e) {
      console.warn('Country table fetch error, falling back to local store:', e);
    }
    return { success: true, data: this.countriesStore };
  }

  async getPopularCountries() {
    try {
      const { data } = await this.db
        .from('Country')
        .select('*')
        .eq('popularForStudy', true)
        .eq('isActive', true)
        .order('name', { ascending: true });

      if (data && data.length > 0) {
        return { success: true, data };
      }
    } catch (e) {
      console.warn('Country table fetch error:', e);
    }
    return { success: true, data: this.countriesStore.filter(c => c.popularForStudy && c.isActive) };
  }

  async getCountryById(id: string) {
    const { data } = await this.db.from('Country').select('*').eq('id', id).single();
    return { success: true, data: data || this.countriesStore.find(c => c.id === id) };
  }

  async getCountryByCode(code: string) {
    const { data } = await this.db
      .from('Country')
      .select('*')
      .eq('code', code.toUpperCase())
      .single();
    return { success: true, data: data || this.countriesStore.find(c => c.code === code.toUpperCase()) };
  }

  async getCountriesByRegion(region: string) {
    const { data } = await this.db
      .from('Country')
      .select('*')
      .ilike('region', `%${region}%`)
      .order('name', { ascending: true });
    return { success: true, data: data || this.countriesStore.filter(c => c.region.toLowerCase().includes(region.toLowerCase())) };
  }

  async createCountry(body: any) {
    const id = randomUUID();
    const newCountry = {
      id,
      name: body.name,
      code: body.code ? body.code.toUpperCase() : body.name.substring(0, 2).toUpperCase(),
      flag: body.flag || '🌐',
      region: body.region || 'Global',
      popularForStudy: body.popularForStudy ?? true,
      isActive: body.isActive ?? true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Store in memory list
    const existingIndex = this.countriesStore.findIndex(c => c.id === id || c.name.toLowerCase() === newCountry.name.toLowerCase());
    if (existingIndex >= 0) {
      this.countriesStore[existingIndex] = newCountry;
    } else {
      this.countriesStore.unshift(newCountry);
    }

    try {
      const { data, error } = await this.db.from('Country').insert(newCountry).select().single();
      if (!error && data) {
        return { success: true, data };
      }
    } catch (e) {
      console.error('Error creating country in DB:', e);
    }
    return { success: true, data: newCountry };
  }

  async updateCountry(id: string, body: any) {
    const updatePayload: any = {
      ...body,
      updatedAt: new Date().toISOString(),
    };
    delete updatePayload.id;

    // Update in-memory store
    const idx = this.countriesStore.findIndex(c => c.id === id);
    if (idx >= 0) {
      this.countriesStore[idx] = { ...this.countriesStore[idx], ...updatePayload };
    }

    try {
      const { data, error } = await this.db.from('Country').update(updatePayload).eq('id', id).select().single();
      if (!error && data) {
        return { success: true, data };
      }
    } catch (e) {
      console.error('Error updating country in DB:', e);
    }
    return { success: true, data: { id, ...updatePayload } };
  }

  async deleteCountry(id: string) {
    // Remove from in-memory store
    this.countriesStore = this.countriesStore.filter(c => c.id !== id);

    try {
      await this.db.from('Country').delete().eq('id', id);
    } catch (e) {
      console.error('Error deleting country from DB:', e);
    }
    return { success: true, id };
  }

  // ==================== SCHOLARSHIPS ====================

  async getAllScholarships(filters: any) {
    const { country, type, limit = 20, offset = 0 } = filters;

    let query = this.db
      .from('Scholarship')
      .select('*', { count: 'exact' })
      .eq('isActive', true)
      .order('createdAt', { ascending: false })
      .range(offset, offset + limit - 1);

    if (country) query = query.ilike('country', `%${country}%`);
    if (type) query = query.eq('type', type);

    const { data, count } = await query;
    return {
      success: true,
      data: data || [],
      pagination: { total: count || 0, limit, offset, hasMore: offset + (data?.length || 0) < (count || 0) },
    };
  }

  async getScholarshipById(id: string) {
    const { data } = await this.db.from('Scholarship').select('*').eq('id', id).single();
    return { success: true, data };
  }

  async getScholarshipsByCountry(country: string) {
    const { data } = await this.db
      .from('Scholarship')
      .select('*')
      .ilike('country', country)
      .eq('isActive', true)
      .order('createdAt', { ascending: false });
    return { success: true, data: data || [] };
  }

  // ==================== COURSES ====================

  async getAllCourses(filters: any) {
    const { level, field, limit = 20, offset = 0 } = filters;

    let query = this.db
      .from('Course')
      .select('*', { count: 'exact' })
      .order('isPopular', { ascending: false })
      .order('name', { ascending: true })
      .range(offset, offset + limit - 1);

    if (level) query = query.ilike('level', `%${level}%`);
    if (field) query = query.ilike('field', `%${field}%`);

    const { data, count } = await query;
    return {
      success: true,
      data: data || [],
      pagination: { total: count || 0, limit, offset, hasMore: offset + (data?.length || 0) < (count || 0) },
    };
  }

  async getPopularCourses() {
    const { data } = await this.db
      .from('Course')
      .select('*')
      .eq('isPopular', true)
      .order('name', { ascending: true });
    return { success: true, data: data || [] };
  }

  async getCourseById(id: string) {
    const { data } = await this.db.from('Course').select('*').eq('id', id).single();
    return { success: true, data };
  }

  async getCoursesByLevel(level: string) {
    const { data } = await this.db
      .from('Course')
      .select('*')
      .ilike('level', `%${level}%`)
      .order('name', { ascending: true });
    return { success: true, data: data || [] };
  }

  async getCoursesByField(field: string) {
    const { data } = await this.db
      .from('Course')
      .select('*')
      .ilike('field', `%${field}%`)
      .order('name', { ascending: true });
    return { success: true, data: data || [] };
  }

  // ==================== OFFICES ====================

  async getAllOffices() {
    try {
      const offices = await this.prisma.office.findMany({
        where: { isActive: true },
        orderBy: [{ city: 'asc' }, { name: 'asc' }],
      });
      if (offices && offices.length > 0) {
        return { success: true, data: offices };
      }
    } catch (_) { }

    try {
      const { data, error } = await this.db
        .from('Office')
        .select('*')
        .eq('isActive', true)
        .order('city', { ascending: true })
        .order('name', { ascending: true });
      if (error) {
        console.error('[ReferenceService.getAllOffices] Error:', error);
        return { success: false, data: [] };
      }
      return { success: true, data: data || [] };
    } catch (e: any) {
      console.error('[ReferenceService.getAllOffices] Exception:', e);
      return { success: false, data: [] };
    }
  }

  async createOffice(data: { name: string; city: string; location: string }) {
    if (!data.name || !data.city || !data.location) {
      throw new Error('Office name, city, and location are required');
    }
    const name = data.name.trim();
    const city = data.city.trim();
    const location = data.location.trim();
    const now = new Date();

    // 1. Try Prisma first for native @updatedAt & @default(now()) handling
    try {
      const created = await this.prisma.office.create({
        data: {
          name,
          city,
          location,
          isActive: true,
        },
      });
      return { success: true, data: created };
    } catch (prismaErr) {
      console.warn('[ReferenceService.createOffice] Prisma insert failed, falling back to Supabase:', prismaErr);
    }

    // 2. Fallback to Supabase client with explicit createdAt and updatedAt
    const id = randomUUID();
    const { data: created, error } = await this.db
      .from('Office')
      .insert({
        id,
        name,
        city,
        location,
        isActive: true,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      })
      .select('*')
      .single();

    if (error) {
      console.error('[ReferenceService.createOffice] Error:', error);
      throw error;
    }
    return { success: true, data: created };
  }

  async updateOffice(id: string, data: { name?: string; city?: string; location?: string; isActive?: boolean }) {
    const updateData: any = {};
    if (data.name !== undefined) updateData.name = data.name.trim();
    if (data.city !== undefined) updateData.city = data.city.trim();
    if (data.location !== undefined) updateData.location = data.location.trim();
    if (data.isActive !== undefined) updateData.isActive = data.isActive;

    try {
      const updated = await this.prisma.office.update({
        where: { id },
        data: updateData,
      });
      return { success: true, data: updated };
    } catch (prismaErr) {
      console.warn('[ReferenceService.updateOffice] Prisma update failed, falling back to Supabase:', prismaErr);
    }

    const updatePayload: any = { ...updateData, updatedAt: new Date().toISOString() };
    const { data: updated, error } = await this.db
      .from('Office')
      .update(updatePayload)
      .eq('id', id)
      .select('*')
      .single();

    if (error) {
      console.error('[ReferenceService.updateOffice] Error:', error);
      throw error;
    }
    return { success: true, data: updated };
  }

  async deleteOffice(id: string) {
    try {
      await this.prisma.office.update({
        where: { id },
        data: { isActive: false },
      });
      return { success: true, message: 'Office deleted successfully' };
    } catch (prismaErr) {
      console.warn('[ReferenceService.deleteOffice] Prisma update failed, falling back to Supabase:', prismaErr);
    }

    const { error } = await this.db
      .from('Office')
      .update({ isActive: false, updatedAt: new Date().toISOString() })
      .eq('id', id);

    if (error) {
      console.error('[ReferenceService.deleteOffice] Error:', error);
      throw error;
    }
    return { success: true, message: 'Office deleted successfully' };
  }

  // ==================== VERSIONED LENDER RULES ====================

  private buildDefaultRuleTemplate(bank: any) {
    const feeMatch = String(bank?.processingFee || '').match(/(\d+(?:\.\d+)?)\s*%/);
    const processingFeePercent = feeMatch ? parseFloat(feeMatch[1]) : 1.0;

    return {
      bankId: bank.id,
      bankName: bank.name,
      shortName: bank.shortName || null,
      version: 0,
      isActive: true,
      isApprovedTemplate: false,
      effectiveFrom: null,
      effectiveTo: null,
      interestRateMin: Number(bank.interestRateMin ?? 10.25),
      interestRateMax: Number(bank.interestRateMax ?? 14.0),
      moratoriumInterestType: 'SIMPLE',
      moratoriumPeriodMonths: 6,
      processingFeePercent,
      processingFeeFlat: 0,
      gstPercent: 18.0,
      maxFoirPercent: 55.0,
      maxLtvPercent: 100.0,
      roundingMode: 'NEAREST',
      roundingPrecision: 0,
      approvedBy: null,
      approvedAt: null,
      notes: 'Derived baseline from Bank Partner config; awaiting Product sign-off.',
    };
  }

  private bankRuleTableReady = false;

  private async ensureBankRuleVersionTable() {
    if (this.bankRuleTableReady) return;
    await this.prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "public"."BankRuleVersion" (
        "id" TEXT NOT NULL,
        "bankId" TEXT NOT NULL,
        "version" INTEGER NOT NULL DEFAULT 1,
        "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "effectiveTo" TIMESTAMP(3),
        "isActive" BOOLEAN NOT NULL DEFAULT true,
        "interestRateMin" DOUBLE PRECISION NOT NULL,
        "interestRateMax" DOUBLE PRECISION NOT NULL,
        "moratoriumInterestType" TEXT NOT NULL DEFAULT 'SIMPLE',
        "moratoriumPeriodMonths" INTEGER NOT NULL DEFAULT 6,
        "processingFeePercent" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
        "processingFeeFlat" DOUBLE PRECISION NOT NULL DEFAULT 0,
        "gstPercent" DOUBLE PRECISION NOT NULL DEFAULT 18.0,
        "maxFoirPercent" DOUBLE PRECISION NOT NULL DEFAULT 55.0,
        "maxLtvPercent" DOUBLE PRECISION NOT NULL DEFAULT 100.0,
        "roundingMode" TEXT NOT NULL DEFAULT 'NEAREST',
        "roundingPrecision" INTEGER NOT NULL DEFAULT 0,
        "approvedBy" TEXT,
        "approvedAt" TIMESTAMP(3),
        "notes" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "BankRuleVersion_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "BankRuleVersion_bankId_fkey" FOREIGN KEY ("bankId") REFERENCES "public"."Bank"("id") ON DELETE CASCADE ON UPDATE CASCADE
      );
    `);
    await this.prisma.$executeRawUnsafe(`
      CREATE UNIQUE INDEX IF NOT EXISTS "BankRuleVersion_bankId_version_key" ON "public"."BankRuleVersion"("bankId", "version");
    `);
    await this.prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "BankRuleVersion_bankId_isActive_effectiveFrom_idx" ON "public"."BankRuleVersion"("bankId", "isActive", "effectiveFrom");
    `);
    this.bankRuleTableReady = true;
  }

  async getLenderRules(bankFilter?: string, asOf?: string) {
    const targetDate = asOf && !isNaN(Date.parse(asOf)) ? new Date(asOf) : new Date();
    const targetIso = targetDate.toISOString();
    const banksRes = await this.getAllBanks();
    const banks: any[] = banksRes?.data || [];
    const normalizedFilter = bankFilter ? bankFilter.trim().toLowerCase() : '';

    const filteredBanks = normalizedFilter
      ? banks.filter(
          (b) =>
            b.id?.toLowerCase() === normalizedFilter ||
            b.shortName?.toLowerCase() === normalizedFilter ||
            b.name?.toLowerCase().includes(normalizedFilter),
        )
      : banks;

    let ruleRows: any[] = [];
    try {
      await this.ensureBankRuleVersionTable();
      const data = await this.prisma.bankRuleVersion.findMany({
        where: {
          isActive: true,
          effectiveFrom: { lte: targetDate },
        },
        orderBy: { version: 'desc' },
      });
      ruleRows = data.filter((r) => !r.effectiveTo || new Date(r.effectiveTo).toISOString() >= targetIso);
    } catch {
      // Fall back cleanly to Bank Partner baseline if BankRuleVersion table is unavailable
    }

    const rules = filteredBanks.map((bank) => {
      const matched = ruleRows.find((r) => r.bankId === bank.id);
      if (matched) {
        return {
          ...matched,
          bankName: bank.name,
          shortName: bank.shortName || null,
          isApprovedTemplate: Boolean(matched.approvedBy && matched.approvedAt),
        };
      }
      return this.buildDefaultRuleTemplate(bank);
    });

    return {
      success: true,
      asOf: targetIso,
      data: rules,
    };
  }

  async getBankRuleVersions(bankId: string) {
    try {
      await this.ensureBankRuleVersionTable();
      const data = await this.prisma.bankRuleVersion.findMany({
        where: { bankId },
        orderBy: { version: 'desc' },
      });

      if (Array.isArray(data) && data.length > 0) {
        return { success: true, data };
      }
    } catch {
      // Fall back to baseline template below
    }

    const bankRes = await this.getBankById(bankId).catch(() => null);
    const bank = bankRes?.data;
    return {
      success: true,
      data: bank ? [this.buildDefaultRuleTemplate(bank)] : [],
    };
  }

  async createBankRuleVersion(
    bankId: string,
    payload: {
      effectiveFrom?: string;
      effectiveTo?: string | null;
      interestRateMin: number;
      interestRateMax: number;
      moratoriumInterestType?: 'SIMPLE' | 'COMPOUND' | 'PARTIAL_SIMPLE' | 'NONE';
      moratoriumPeriodMonths?: number;
      processingFeePercent?: number;
      processingFeeFlat?: number;
      gstPercent?: number;
      maxFoirPercent?: number;
      maxLtvPercent?: number;
      roundingMode?: 'NEAREST' | 'CEIL' | 'FLOOR';
      roundingPrecision?: number;
      approvedBy?: string;
      notes?: string;
    },
  ) {
    await this.ensureBankRuleVersionTable();
    const now = new Date();
    const effectiveFromDate = payload.effectiveFrom && !isNaN(Date.parse(payload.effectiveFrom))
      ? new Date(payload.effectiveFrom)
      : now;
    const effectiveToDate = payload.effectiveTo && !isNaN(Date.parse(payload.effectiveTo))
      ? new Date(payload.effectiveTo)
      : null;

    const latest = await this.prisma.bankRuleVersion.findFirst({
      where: { bankId },
      orderBy: { version: 'desc' },
      select: { version: true },
    });

    const nextVersion = (latest?.version || 0) + 1;

    await this.prisma.bankRuleVersion.updateMany({
      where: { bankId, isActive: true },
      data: { isActive: false, effectiveTo: effectiveFromDate, updatedAt: now },
    });

    const data = await this.prisma.bankRuleVersion.create({
      data: {
        id: randomUUID(),
        bankId,
        version: nextVersion,
        effectiveFrom: effectiveFromDate,
        effectiveTo: effectiveToDate,
        isActive: true,
        interestRateMin: Number(payload.interestRateMin),
        interestRateMax: Number(payload.interestRateMax),
        moratoriumInterestType: payload.moratoriumInterestType || 'SIMPLE',
        moratoriumPeriodMonths: payload.moratoriumPeriodMonths ?? 6,
        processingFeePercent: payload.processingFeePercent ?? 1.0,
        processingFeeFlat: payload.processingFeeFlat ?? 0,
        gstPercent: payload.gstPercent ?? 18.0,
        maxFoirPercent: payload.maxFoirPercent ?? 55.0,
        maxLtvPercent: payload.maxLtvPercent ?? 100.0,
        roundingMode: payload.roundingMode || 'NEAREST',
        roundingPrecision: payload.roundingPrecision ?? 0,
        approvedBy: payload.approvedBy || null,
        approvedAt: payload.approvedBy ? now : null,
        notes: payload.notes || null,
      },
    });

    return { success: true, data };
  }

  // ==================== AUDIT VERDICT OPTIONS ====================

  private static readonly DEFAULT_AUDIT_VERDICTS = [
    { id: 'verdict-submitted-to-bank', code: 'submitted_to_bank', label: 'Submitted to Bank', color: 'indigo', sortOrder: 1 },
    { id: 'verdict-file-logged', code: 'file_logged', label: 'File Logged', color: 'amber', sortOrder: 2 },
    { id: 'verdict-in-review', code: 'in_review', label: 'In Review', color: 'indigo', sortOrder: 3 },
    { id: 'verdict-pending-docs', code: 'pending_docs', label: 'Pending Docs', color: 'amber', sortOrder: 4 },
    { id: 'verdict-ineligible', code: 'ineligible', label: 'Ineligible', color: 'rose', sortOrder: 5 },
    { id: 'verdict-sanctioned', code: 'sanctioned', label: 'Sanctioned', color: 'emerald', sortOrder: 6 },
    { id: 'verdict-disbursed', code: 'disbursed', label: 'Disbursed', color: 'violet', sortOrder: 7 },
    { id: 'verdict-rejected', code: 'rejected', label: 'Rejected', color: 'rose', sortOrder: 8 },
  ];

  private auditVerdictTableReady = false;

  private async ensureAuditVerdictsTable() {
    if (this.auditVerdictTableReady) return;
    await (this.prisma as any).$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "AuditVerdictOption" (
        "id" TEXT PRIMARY KEY,
        "userId" TEXT,
        "code" TEXT NOT NULL,
        "label" TEXT NOT NULL,
        "color" TEXT NOT NULL DEFAULT 'indigo',
        "sortOrder" INTEGER NOT NULL DEFAULT 0,
        "isActive" BOOLEAN NOT NULL DEFAULT true,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await (this.prisma as any).$executeRawUnsafe(`
      ALTER TABLE "AuditVerdictOption" ADD COLUMN IF NOT EXISTS "userId" TEXT;
    `);

    await (this.prisma as any).$executeRawUnsafe(`
      ALTER TABLE "AuditVerdictOption" DROP CONSTRAINT IF EXISTS "AuditVerdictOption_code_key";
    `);

    await (this.prisma as any).$executeRawUnsafe(`
      CREATE UNIQUE INDEX IF NOT EXISTS "AuditVerdictOption_user_code_uq"
      ON "AuditVerdictOption" (COALESCE("userId", ''), "code");
    `);

    const countRows: any[] = await (this.prisma as any).$queryRawUnsafe(
      `SELECT COUNT(*)::int AS cnt FROM "AuditVerdictOption" WHERE "userId" IS NULL`,
    );
    const count = Number(countRows?.[0]?.cnt || 0);
    if (count === 0) {
      for (const item of ReferenceService.DEFAULT_AUDIT_VERDICTS) {
        await (this.prisma as any).$executeRawUnsafe(
          `INSERT INTO "AuditVerdictOption" ("id", "userId", "code", "label", "color", "sortOrder", "isActive")
           VALUES ($1, NULL, $2, $3, $4, $5, true)
           ON CONFLICT DO NOTHING`,
          item.id,
          item.code,
          item.label,
          item.color,
          item.sortOrder,
        );
      }
    }
    this.auditVerdictTableReady = true;
  }

  private async ensureUserVerdictsSeeded(userId: string) {
    const countRows: any[] = await (this.prisma as any).$queryRawUnsafe(
      `SELECT COUNT(*)::int AS cnt FROM "AuditVerdictOption" WHERE "userId" = $1`,
      userId,
    );
    if (Number(countRows?.[0]?.cnt || 0) === 0) {
      for (const item of ReferenceService.DEFAULT_AUDIT_VERDICTS) {
        await (this.prisma as any).$executeRawUnsafe(
          `INSERT INTO "AuditVerdictOption" ("id", "userId", "code", "label", "color", "sortOrder", "isActive")
           VALUES ($1, $2, $3, $4, $5, $6, true)
           ON CONFLICT DO NOTHING`,
          `verdict-${randomUUID()}`,
          userId,
          item.code,
          item.label,
          item.color,
          item.sortOrder,
        );
      }
    }
  }

  async getAuditVerdicts(userId?: string) {
    try {
      await this.ensureAuditVerdictsTable();
      if (userId) {
        await this.ensureUserVerdictsSeeded(userId);
        const rows: any[] = await (this.prisma as any).$queryRawUnsafe(
          `SELECT "id", "userId", "code", "label", "color", "sortOrder", "isActive", "createdAt", "updatedAt"
           FROM "AuditVerdictOption"
           WHERE "userId" = $1 AND "isActive" = true
           ORDER BY "sortOrder" ASC, "createdAt" ASC`,
          userId,
        );
        return { success: true, data: rows };
      }

      const rows: any[] = await (this.prisma as any).$queryRawUnsafe(
        `SELECT "id", "userId", "code", "label", "color", "sortOrder", "isActive", "createdAt", "updatedAt"
         FROM "AuditVerdictOption"
         WHERE "userId" IS NULL AND "isActive" = true
         ORDER BY "sortOrder" ASC, "createdAt" ASC`,
      );
      return { success: true, data: rows };
    } catch (err: any) {
      console.warn('[ReferenceService.getAuditVerdicts] Falling back to defaults:', err?.message || err);
      return { success: true, data: ReferenceService.DEFAULT_AUDIT_VERDICTS };
    }
  }

  async createAuditVerdict(
    body: { label: string; code?: string; color?: string; sortOrder?: number },
    userId?: string,
  ) {
    await this.ensureAuditVerdictsTable();
    if (userId) {
      await this.ensureUserVerdictsSeeded(userId);
    }

    const label = (body.label || '').trim();
    if (!label) throw new Error('Verdict label is required');

    const code = (body.code || label)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (!code) throw new Error('Valid verdict code is required');

    const id = `verdict-${randomUUID()}`;
    const color = (body.color || 'indigo').trim().toLowerCase();
    const sortOrder = Number.isFinite(Number(body.sortOrder)) ? Number(body.sortOrder) : 50;

    await (this.prisma as any).$executeRawUnsafe(
      `INSERT INTO "AuditVerdictOption" ("id", "userId", "code", "label", "color", "sortOrder", "isActive")
       VALUES ($1, $2, $3, $4, $5, $6, true)
       ON CONFLICT (COALESCE("userId", ''), "code") DO UPDATE SET
         "label" = EXCLUDED."label",
         "color" = EXCLUDED."color",
         "sortOrder" = EXCLUDED."sortOrder",
         "isActive" = true,
         "updatedAt" = NOW()`,
      id,
      userId || null,
      code,
      label,
      color,
      sortOrder,
    );

    const rows: any[] = userId
      ? await (this.prisma as any).$queryRawUnsafe(
          `SELECT * FROM "AuditVerdictOption" WHERE "userId" = $1 AND "code" = $2 LIMIT 1`,
          userId,
          code,
        )
      : await (this.prisma as any).$queryRawUnsafe(
          `SELECT * FROM "AuditVerdictOption" WHERE "userId" IS NULL AND "code" = $1 LIMIT 1`,
          code,
        );
    return { success: true, data: rows?.[0] || { id, userId: userId || null, code, label, color, sortOrder, isActive: true } };
  }

  async updateAuditVerdict(
    id: string,
    body: { label?: string; code?: string; color?: string; sortOrder?: number; isActive?: boolean },
    userId?: string,
  ) {
    await this.ensureAuditVerdictsTable();
    const existingRows: any[] = userId
      ? await (this.prisma as any).$queryRawUnsafe(
          `SELECT * FROM "AuditVerdictOption" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
          id,
          userId,
        )
      : await (this.prisma as any).$queryRawUnsafe(
          `SELECT * FROM "AuditVerdictOption" WHERE "id" = $1 LIMIT 1`,
          id,
        );
    const existing = existingRows?.[0];
    if (!existing) throw new Error('Audit verdict option not found');

    const label = body.label !== undefined ? body.label.trim() : existing.label;
    const code = body.code !== undefined
      ? body.code.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
      : existing.code;
    const color = body.color !== undefined ? body.color.trim().toLowerCase() : existing.color;
    const sortOrder = body.sortOrder !== undefined ? Number(body.sortOrder) : existing.sortOrder;
    const isActive = body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive;

    await (this.prisma as any).$executeRawUnsafe(
      `UPDATE "AuditVerdictOption"
       SET "label" = $1, "code" = $2, "color" = $3, "sortOrder" = $4, "isActive" = $5, "updatedAt" = NOW()
       WHERE "id" = $6`,
      label,
      code,
      color,
      sortOrder,
      isActive,
      id,
    );

    return { success: true, data: { id, userId: existing.userId || null, code, label, color, sortOrder, isActive } };
  }

  async deleteAuditVerdict(id: string, userId?: string) {
    await this.ensureAuditVerdictsTable();
    if (userId) {
      await (this.prisma as any).$executeRawUnsafe(
        `DELETE FROM "AuditVerdictOption" WHERE "id" = $1 AND "userId" = $2`,
        id,
        userId,
      );
    } else {
      await (this.prisma as any).$executeRawUnsafe(
        `DELETE FROM "AuditVerdictOption" WHERE "id" = $1`,
        id,
      );
    }
    return { success: true, message: 'Audit verdict removed' };
  }
}
