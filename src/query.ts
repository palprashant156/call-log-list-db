export const callQuery = (body: any) => {
  const {
    page = 1,
    perPage = 20,
    callFilter = {},
    sortKey = '',
    sortValue = '',
    search = '',
  } = body;

  const allowedSortColumns: Record<string, string> = {
    sourceNumber: 's.source_number',
    startTime: 'fc.call_starttime',
  };
  const orderByCol = allowedSortColumns[sortKey] || 'fc.call_starttime';
  const orderByDir = sortValue === 'desc' ? 'DESC' : 'ASC';
  const offset = (page - 1) * perPage;

  const searchWords = search?.trim()
    ? search
        .trim()
        .toLowerCase()
        .split(' ')
        .filter((w: string) => w.length > 2)
    : [];

  const searchCondition = searchWords.length
    ? searchWords
        .map(
          (word: string) => `
        (
          -- Tags
          EXISTS (
            SELECT 1
            FROM UNNEST(cl.voip_tag_ids) AS t_id
            JOIN voip.voip_tag_info vti
              ON vti.voip_tag_id = t_id::int
              AND vti.is_deleted = false
            WHERE vti.voip_tag_name ILIKE '%${word}%'
          )

          -- From Number (patient name + patient number)
          OR p.first_name                    ILIKE '%${word}%'
          OR p.last_name                     ILIKE '%${word}%'
          OR cl.patient_number               ILIKE '%${word}%'

          -- To Number (purchased phone number name + number)
          OR ppn.phone_number_name           ILIKE '%${word}%'
          OR ppn.phone_number                ILIKE '%${word}%'

          -- Extension (name + number)
          OR pe.extension_name               ILIKE '%${word}%'
          OR pe.extension_caller_id::text    ILIKE '%${word}%'
        )
      `,
        )
        .join(' AND ')
    : null;

  const params = [
    callFilter.answerStatus?.length ? callFilter.answerStatus : [], // $1
    callFilter.source?.length ? callFilter.source : [], // $2
    callFilter.startDate ?? null, // $3
    callFilter.endDate ?? null, // $4
    callFilter.extension?.length ? callFilter.extension : [], // $5
    callFilter.tags?.length ? callFilter.tags : [], // $6
    callFilter.numbers?.length ? callFilter.numbers : [], // $7
    callFilter.duration ?? 'Any', // $8
    perPage, // $9
    offset, // $10
  ];

  const sql = `
    WITH filtered_calls AS (
      SELECT cl.*,
        EXTRACT(EPOCH FROM (call_endtime - call_starttime))::int AS duration
      FROM voip.call_log cl
        LEFT JOIN voip.purchased_phone_number ppn
          ON ppn.purchased_phone_number_id = cl.purchased_phone_number_id
        LEFT JOIN voip.phone_extension pe
          ON pe.phone_extension_id = cl.phone_extension_id
          AND pe.is_deleted = false
          AND pe.is_active  = true
        LEFT JOIN public.patient p
          ON p.patient_id = cl.patient_id
        WHERE
        -- $1 answer status
        cl.is_deleted = false
        AND cl.is_active = true

        -- $1 answer status
        AND (
          COALESCE(array_length($1::text[], 1), 0) = 0
          OR cl.call_answer_status = ANY($1::text[])
        )

        -- $2 source
        AND (
          COALESCE(array_length($2::text[], 1), 0) = 0
          OR cl.source = ANY($2::text[])
        )

        -- $3 $4 date range
        AND ($3::timestamptz IS NULL OR cl.call_starttime >= $3::timestamptz)
        AND ($4::timestamptz IS NULL OR cl.call_starttime <= $4::timestamptz)

        -- $5 extension
        AND (
          COALESCE(array_length($5::text[], 1), 0) = 0
          OR cl.phone_extension_id IN (
            SELECT phone_extension_id
            FROM voip.phone_extension
            WHERE extension_name = ANY($5::text[])
              AND is_deleted = false
              AND is_active = true
          )
        )

        -- $6 tags
        AND (
          COALESCE(array_length($6::text[], 1), 0) = 0
          OR EXISTS (
            SELECT 1
            FROM UNNEST(cl.voip_tag_ids) AS t_id
            JOIN voip.voip_tag_info vti
              ON vti.voip_tag_id = t_id::int
              AND vti.is_deleted = false
            WHERE vti.voip_tag_name = ANY($6::text[])
          )
        )

  -- $7 numbers
  AND (
    COALESCE(array_length($7::text[], 1), 0) = 0
    OR cl.purchased_phone_number_id IN (
      SELECT purchased_phone_number_id
      FROM voip.purchased_phone_number
      WHERE phone_number_name = ANY($7::text[])
    )
  )

  -- $8 duration
  AND (
    $8 = ''
    OR (
      $8 = 'Any'
      AND EXTRACT(EPOCH FROM (cl.call_endtime - cl.call_starttime))::int <= 15
    )
    OR EXTRACT(EPOCH FROM (cl.call_endtime - cl.call_starttime))::int >
      CASE $8
        WHEN 'Greater Than 90 Seconds' THEN 90
        WHEN 'Greater Than 60 Seconds' THEN 60
        WHEN 'Greater Than 30 Seconds' THEN 30
        WHEN 'Greater Than 15 Seconds' THEN 15
      END
  )

        -- $9 search
        ${searchCondition ? `AND (${searchCondition})` : '-- no search term'}
    ),

    duration as(
        SELECT *,
          EXTRACT(EPOCH FROM (call_endtime - call_starttime))::int AS duration
        FROM voip.call_log
      ),

    tag_names AS (
      SELECT
        fc.call_log_id,
        ARRAY_AGG(DISTINCT t.voip_tag_name ORDER BY t.voip_tag_name)
          FILTER (WHERE t.voip_tag_name IS NOT NULL) AS tags
      FROM filtered_calls fc
      LEFT JOIN LATERAL UNNEST(fc.voip_tag_ids) AS valid_tags(tag_id) ON TRUE
      LEFT JOIN voip.voip_tag_info t
        ON t.voip_tag_id = valid_tags.tag_id::INTEGER
        AND t.is_deleted = false
      GROUP BY fc.call_log_id
    ),

    extension AS (
      SELECT
        fc.call_log_id,
        pe.phone_extension_id AS number,
        pe.extension_name     AS name
      FROM filtered_calls fc
      LEFT JOIN voip.phone_extension pe
        ON pe.phone_extension_id = fc.phone_extension_id
      WHERE pe.is_deleted = false AND pe.is_active = true
    ),

    sourceNumber AS (
      SELECT
        fc.call_log_id,
        CASE
          WHEN fc.call_direction = 'incoming' THEN p.first_name || ' ' || p.last_name
          WHEN fc.call_direction = 'outgoing' THEN ppn.phone_number_name
        END AS source_name,
        CASE
          WHEN fc.call_direction = 'incoming' THEN fc.patient_number
          WHEN fc.call_direction = 'outgoing' THEN ppn.phone_number
        END AS source_number
      FROM filtered_calls fc
      LEFT JOIN public.patient p
        ON p.patient_id = fc.patient_id
      LEFT JOIN voip.purchased_phone_number ppn
        ON ppn.purchased_phone_number_id = fc.purchased_phone_number_id
    ),

    contactDetail AS (
      SELECT
        fc.call_log_id,
        p.first_name || ' ' || p.last_name AS name,
        fc.patient_number                   AS number
      FROM filtered_calls fc
      LEFT JOIN public.patient p
        ON p.patient_id = fc.patient_id
    )

    SELECT json_build_object(

      -- total count (unsliced)
      'totalCount', (SELECT COUNT(*) FROM filtered_calls WHERE is_deleted = false AND is_active = true),

      -- answer status breakdown
      'answerStatusCounts', (
        SELECT json_agg(row_to_json(result))
        FROM (
          SELECT call_answer_status AS type, COUNT(*) AS count
          FROM voip.call_log
          WHERE is_deleted = false AND is_active = true
          GROUP BY call_answer_status
        ) result
      ),

      -- number breakdown
      'numbersCounts', (
        SELECT json_agg(row_to_json(result))
        FROM (
          SELECT pe.phone_number_name AS type, COUNT(*) AS count
          FROM voip.call_log fc
          LEFT JOIN voip.purchased_phone_number pe
            ON pe.purchased_phone_number_id = fc.purchased_phone_number_id
          WHERE fc.is_deleted = false AND fc.is_active = true
          GROUP BY pe.phone_number_name
        ) result
      ),

      -- extension breakdown
      'extensionCounts', (
        SELECT json_agg(row_to_json(result))
        FROM (
          SELECT pe.extension_name AS type, COUNT(*) AS count
          FROM voip.call_log fc
          LEFT JOIN voip.phone_extension pe
            ON pe.phone_extension_id = fc.phone_extension_id
          WHERE fc.is_deleted = false AND fc.is_active = true
          GROUP BY pe.extension_name
        ) result
      ),

      -- source breakdown
      'sourceCounts', (
        SELECT json_agg(row_to_json(result))
        FROM (
          SELECT source AS type, COUNT(*) AS count
          FROM voip.call_log
          WHERE is_deleted = false AND is_active = true
          GROUP BY source
        ) result
      ),

      -- tags breakdown
      'tagsCounts', (
        SELECT json_agg(row_to_json(result))
        FROM (
          SELECT vti.voip_tag_name AS type, COUNT(*) AS count
          FROM voip.call_log fc
          LEFT JOIN LATERAL UNNEST(fc.voip_tag_ids) AS valid_tags(tag_id) ON TRUE
          LEFT JOIN voip.voip_tag_info vti
            ON vti.voip_tag_id = valid_tags.tag_id::INTEGER
            AND vti.is_deleted = false
          WHERE fc.is_deleted = false AND fc.is_active = true
          GROUP BY vti.voip_tag_name
        ) result
      ),

      -- duration breakdown
      'durationCounts', (
        SELECT COALESCE(json_agg(row_to_json(result)), '[]'::json)
        FROM (
          SELECT
            CASE
              WHEN duration > 90 THEN 'Greater Than 90 Seconds'
              WHEN duration > 60 THEN 'Greater Than 60 Seconds'
              WHEN duration > 30 THEN 'Greater Than 30 Seconds'
              WHEN duration > 15 THEN 'Greater Than 15 Seconds'
              ELSE 'Any'
            END AS type,
            COUNT(*) AS count
          FROM duration
          WHERE is_deleted = false AND is_active = true
          GROUP BY type
        ) result
      ),

      -- paginated call list  $9 $10
      'calls', (
        SELECT json_agg(row_to_json(result))
        FROM (
          SELECT
            fc.call_log_id            AS id,
            fc.call_answer_status     AS answerStatus,
            fc.call_direction         AS direction,
            fc.duration,
            fc.source,
            fc.is_call_read_status    AS readCallStatus,
            fc.call_qualified_status  AS isQualified,
            fc.call_starttime         AS startTime,
            COALESCE(tn.tags, '{}')   AS tags,
            json_build_object(
              'name',   e.name,
              'number', e.number
            ) AS extension,
            json_build_object(
              'name',   s.source_name,
              'number', s.source_number
            ) AS sourceNumber,
            json_build_object(
              'name',   cd.name,
              'number', cd.number
            ) AS contactDetail
          FROM filtered_calls fc
          LEFT JOIN tag_names    tn ON tn.call_log_id = fc.call_log_id
          LEFT JOIN extension    e  ON e.call_log_id  = fc.call_log_id
          LEFT JOIN sourceNumber s  ON s.call_log_id  = fc.call_log_id
          LEFT JOIN contactDetail cd ON cd.call_log_id = fc.call_log_id
          ORDER BY ${orderByCol} ${orderByDir}
          LIMIT $9
          OFFSET $10
        ) result
      )

    ) AS response;
  `;

  return { sql, params };
};
